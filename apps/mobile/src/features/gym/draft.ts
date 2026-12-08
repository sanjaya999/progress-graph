/**
 * The workout being logged. Text stays as typed; kilograms are derived on save.
 * It is kept in storage so Android reclaiming the app mid-session loses nothing.
 * Type-only imports keep this module loadable by the node test runner.
 */
import type { EquipmentType, MuscleGroup, WeightUnit } from '@progress-graph/core';

import type { ServerExercise } from '../../lib/api';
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
