/**
 * Variations of a split ("Pull A", "Pull B"): which belong to today's split,
 * what a finished workout did differently, and the next free name. Type-only
 * imports keep this module loadable by the node test runner.
 */
import type { VariationExercise, WorkoutScheduleDay, WorkoutSet, WorkoutVariation } from '@progress-graph/core';

import type { ServerWorkout } from '../../lib/api';
// Extensions let the node test runner load these.
import { WEEK_ORDER, dayLabel } from '../../lib/workoutSchedule.ts';

/** Mirrors `splitKey` in core, which the node test runner can't load: case, outer and repeated spaces ignored. */
export function splitKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Each training split of the week once, Monday first, named as the schedule first names it. */
export function scheduleSplits(schedule: readonly WorkoutScheduleDay[]): string[] {
  const splits = new Map<string, string>();
  for (const weekday of WEEK_ORDER) {
    const day = schedule[weekday];
    if (!day || day.isRest) continue;
    const label = dayLabel(day);
    if (!splits.has(splitKey(label))) splits.set(splitKey(label), label);
  }
  return [...splits.values()];
}

/** The split's variations in their saved order. */
export function variationsOf(variations: readonly WorkoutVariation[], split: string): WorkoutVariation[] {
  const key = splitKey(split);
  return variations.filter((variation) => splitKey(variation.split) === key).sort((a, b) => a.position - b.position);
}

/** The variation a split starts as: its default, else its first. */
export function defaultVariation(variations: readonly WorkoutVariation[]): WorkoutVariation | null {
  return variations.find((variation) => variation.isDefault) ?? variations[0] ?? null;
}

/**
 * The workout already saved today for the split, which today's ticks add to
 * rather than starting another: one trained as any of the split's variations,
 * or titled like the split. The latest save wins.
 */
export function savedToday(
  workouts: readonly ServerWorkout[],
  today: string,
  split: string,
  variations: readonly WorkoutVariation[],
): ServerWorkout | null {
  const key = splitKey(split);
  const ids = new Set(variations.map((variation) => variation.id));
  let latest: ServerWorkout | null = null;
  for (const workout of workouts) {
    if (workout.dateKey !== today) continue;
    const ofSplit = workout.variationId ? ids.has(workout.variationId) : splitKey(workout.title) === key;
    if (ofSplit && (!latest || (workout.createdAt ?? '') > (latest.createdAt ?? ''))) latest = workout;
  }
  return latest;
}

type SetShape = Pick<WorkoutSet, 'exerciseId' | 'exerciseName' | 'muscleGroup' | 'equipment' | 'isWarmup'>;

/** The machines of a workout in the order first trained, each with its working and warm-up set counts. */
export function exercisesFromSets(sets: readonly SetShape[]): VariationExercise[] {
  const byId = new Map<string, VariationExercise>();
  for (const set of sets) {
    const exercise = byId.get(set.exerciseId) ?? {
      exerciseId: set.exerciseId,
      exerciseName: set.exerciseName,
      muscleGroup: set.muscleGroup,
      equipment: set.equipment,
      sets: 0,
      warmupSets: 0,
    };
    if (set.isWarmup) exercise.warmupSets += 1;
    else exercise.sets += 1;
    byId.set(set.exerciseId, exercise);
  }
  // A variation lists at least one working set per machine.
  return [...byId.values()].map((exercise) => ({ ...exercise, sets: Math.max(1, Math.min(20, exercise.sets)), warmupSets: Math.min(10, exercise.warmupSets) }));
}

/** "Pull A", then "Pull B" and on, skipping names the split already has. */
export function nextVariationName(split: string, taken: readonly string[]): string {
  const label = split.trim().replace(/\s+/g, ' ');
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let index = 0; ; index++) {
    const suffix = index < letters.length ? letters[index] : String(index + 1);
    // Within MAX_VARIATION_NAME (40) from core.
    const name = `${label.slice(0, 39 - suffix.length).trimEnd()} ${suffix}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}
