/**
 * The workout being logged. Text stays as typed; kilograms are derived on save.
 * It is kept in storage so Android reclaiming the app mid-session loses nothing.
 * Type-only imports keep this module loadable by the node test runner.
 */
import type { EquipmentType, MuscleGroup, WeightUnit, WorkoutVariation } from '@progress-graph/core';

import type { ServerExercise, ServerWorkout } from '../../lib/api';
// The extension lets the node test runner load it.
import { splitKey } from './variations.ts';
import type { WorkoutClock } from './workoutClock';

export interface DraftSet {
  key: string;
  weight: string;
  reps: string;
  rpe: string;
  warmup: boolean;
  done: boolean;
}

export interface DraftBlock {
  key: string;
  exerciseId: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  sets: DraftSet[];
}

export interface WorkoutDraft {
  title: string;
  dateKey: string;
  duration: string;
  notes: string;
  /** The unit the weight strings were typed in. */
  unit: WeightUnit;
  blocks: DraftBlock[];
  /** Kept with the sets so the elapsed time survives Android reclaiming the app. */
  clock: WorkoutClock;
  /** The variation it is trained as. Absent from drafts saved before variations. */
  variationId?: string | null;
  /** Set when continuing a saved workout: Finish replaces that workout instead of adding one. */
  workoutId?: string;
}

/** What storage holds: only the account that typed a draft gets it back. */
export interface StoredDraft {
  userId: string;
  draft: WorkoutDraft;
}

let counter = 0;
const newKey = () => `${Date.now().toString(36)}-${counter++}`;

export function emptyDraft(dateKey: string, unit: WeightUnit): WorkoutDraft {
  return { title: '', dateKey, duration: '', notes: '', unit, blocks: [], clock: { startedAt: null, rest: null } };
}

export function newSet(warmup = false): DraftSet {
  return { key: newKey(), weight: '', reps: '', rpe: '', warmup, done: false };
}

export function newBlock(exercise: ServerExercise, setCount: number): DraftBlock {
  return {
    key: newKey(),
    exerciseId: exercise.id,
    name: exercise.name,
    muscleGroup: exercise.muscleGroup,
    equipment: exercise.equipment,
    sets: Array.from({ length: Math.max(1, setCount) }, () => newSet()),
  };
}

export function parseDecimal(input: string): number | null {
  const value = Number(input.trim().replace(',', '.'));
  return input.trim() && Number.isFinite(value) && value >= 0 ? value : null;
}

/** A row's typed values as the server stores them. */
export interface SetValues {
  weightKg: number;
  reps: number;
  rpe: number | null;
}

/**
 * A row's typed values in kilograms, or what to fix, such as "enter the weight".
 * Unloaded bodyweight movements may leave the weight empty.
 */
export function parseRow(
  row: Pick<DraftSet, 'weight' | 'reps' | 'rpe'>,
  bodyweight: boolean,
  toKg: (typed: number) => number,
): SetValues | { error: string } {
  const reps = parseDecimal(row.reps);
  if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > 1000) return { error: 'enter whole reps from 1' };
  const typed = !row.weight.trim() && bodyweight ? 0 : parseDecimal(row.weight);
  if (typed === null) return { error: 'enter the weight' };
  const weightKg = toKg(typed);
  if (weightKg > 2000) return { error: 'that weight is too large' };
  const rpe = parseDecimal(row.rpe);
  if (row.rpe.trim() && (rpe === null || rpe < 1 || rpe > 10 || !Number.isInteger(rpe * 2))) {
    return { error: 'RPE runs from 1 to 10 in half steps' };
  }
  return { weightKg, reps, rpe };
}


/** The latest logged workout titled like the split, ignoring case and spacing. */
export function findLastWorkoutForSplit(workouts: ServerWorkout[], splitLabel: string): ServerWorkout | null {
  const key = splitKey(splitLabel);
  if (!key) return null;
  let latest: ServerWorkout | null = null;
  for (const workout of workouts) {
    if (workout.sets.length === 0 || splitKey(workout.title) !== key) continue;
    const newer =
      !latest ||
      workout.dateKey > latest.dateKey ||
      (workout.dateKey === latest.dateKey && (workout.createdAt ?? '') > (latest.createdAt ?? ''));
    if (newer) latest = workout;
  }
  return latest;
}

/**
 * What starting a split fills in: the latest workout titled like the split, plus every other
 * workout saved that same day, in the order they were saved. A gym visit saved one exercise
 * at a time ("Workout", "Cable row", …) still comes back whole. Workouts titled as one of
 * `otherSplits` are left out, so a Push and a Pull on the same day stay apart.
 */
export function templateForSplit(
  workouts: ServerWorkout[],
  splitLabel: string,
  otherSplits: readonly string[] = [],
): ServerWorkout | null {
  const latest = findLastWorkoutForSplit(workouts, splitLabel);
  if (!latest) return null;
  const key = splitKey(splitLabel);
  const others = new Set(otherSplits.map(splitKey).filter((other) => other !== key));
  const day = workouts
    .filter((workout) => workout.dateKey === latest.dateKey && workout.sets.length > 0 && !others.has(splitKey(workout.title)))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  if (day.length <= 1) return latest;
  const sets = day
    .flatMap((workout) => [...workout.sets].sort((a, b) => a.setNumber - b.setNumber))
    .map((set, index) => ({ ...set, setNumber: index + 1 }));
  return { ...latest, sets, workingSetsCount: sets.filter((set) => !set.isWarmup).length };
}

/**
 * A fresh draft for `dateKey` holding the workout's exercises in the order they
 * were trained, each with as many empty rows as it had sets, warm-ups kept.
 */
export function draftFromWorkout(workout: ServerWorkout, dateKey: string, unit: WeightUnit): WorkoutDraft {
  const blocks = new Map<string, DraftBlock>();
  for (const set of [...workout.sets].sort((a, b) => a.setNumber - b.setNumber)) {
    let block = blocks.get(set.exerciseId);
    if (!block) {
      block = {
        key: newKey(),
        exerciseId: set.exerciseId,
        name: set.exerciseName,
        muscleGroup: set.muscleGroup,
        equipment: set.equipment,
        sets: [],
      };
      blocks.set(set.exerciseId, block);
    }
    block.sets.push(newSet(set.isWarmup));
  }
  return { ...emptyDraft(dateKey, unit), title: workout.title.trim(), blocks: [...blocks.values()] };
}

/** A fresh draft holding the variation's machines, each with its warm-up rows first. */
export function draftFromVariation(variation: WorkoutVariation, dateKey: string, unit: WeightUnit): WorkoutDraft {
  const blocks = variation.exercises.map((exercise) => ({
    key: newKey(),
    exerciseId: exercise.exerciseId,
    name: exercise.exerciseName,
    muscleGroup: exercise.muscleGroup,
    equipment: exercise.equipment,
    sets: [
      ...Array.from({ length: exercise.warmupSets }, () => newSet(true)),
      ...Array.from({ length: Math.max(1, exercise.sets) }, () => newSet()),
    ],
  }));
  return { ...emptyDraft(dateKey, unit), title: variation.split.trim(), variationId: variation.id, blocks };
}

/**
 * A saved workout reopened to carry on: every set ticked with what was saved,
 * and the clock set back by its saved duration so the elapsed time continues.
 */
export function draftFromSaved(
  workout: ServerWorkout,
  unit: WeightUnit,
  weightOf: (kg: number) => string,
  now: number,
): WorkoutDraft {
  const filled = draftFromWorkout(workout, workout.dateKey, unit);
  const sets = [...workout.sets].sort((a, b) => a.setNumber - b.setNumber);
  // `draftFromWorkout` made one row per saved set, in the same order.
  const blocks = filled.blocks.map((block) => {
    const saved = sets.filter((set) => set.exerciseId === block.exerciseId);
    return {
      ...block,
      sets: block.sets.map((row, index) => {
        const set = saved[index];
        if (!set) return row;
        return { ...row, weight: weightOf(set.weightKg), reps: String(set.reps), rpe: set.rpe == null ? '' : String(set.rpe), done: true };
      }),
    };
  });
  return {
    ...filled,
    blocks,
    notes: workout.notes ?? '',
    variationId: workout.variationId ?? null,
    workoutId: workout.id,
    clock: { startedAt: workout.durationMin ? now - workout.durationMin * 60_000 : null, rest: null },
  };
}
