/** How one exercise comes along: its entries in a range, what came before, and the next round number. Free of React Native, so it runs under `node --test`. */
import { computeExerciseProgress, displayWeight, flattenSessionSets } from '@progress-graph/core';
import type { ExerciseProgressPoint, WeightUnit, WorkoutSessionWithSets } from '@progress-graph/core';

import { buildLineGraph, cardBox, climbScale, daysApart, forecastOf, ghostOn, nextRound } from './graph.ts';
import type { Forecast, LineGraph } from './graph.ts';

export type StrengthRange = '30d' | '90d' | 'all';
export const STRENGTH_DAYS: Readonly<Record<StrengthRange, number | null>> = { '30d': 30, '90d': 90, all: null };

/** The next target is a round number of these, at least six tenths of one away. */
const TARGET_EVERY = { kg: 5, lb: 10, reps: 5 } as const;
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];
const MOST_STEPS = 5;
/** A target further off than this gets no date. */
const WITHIN_DAYS = 120;
const WEEK = 7;

/** Kilograms and pounds to the half, as plates go. */
export const half = (value: number) => Math.round(value * 2) / 2;

/**
 * All days of one exercise, oldest first, with today's from the workouts on the phone: a set counts at
 * once and also offline.
 */
export function liftsOf(points: readonly ExerciseProgressPoint[], workouts: readonly WorkoutSessionWithSets[], today: string, exerciseId: string): ExerciseProgressPoint[] {
  const own = computeExerciseProgress(flattenSessionSets(workouts.filter((workout) => workout.dateKey === today)), exerciseId).points;
  return [...points.filter((point) => point.dateKey !== today), ...own];
}

/** An exercise that was never loaded, such as pull-ups, is measured in repetitions. */
export const inReps = (points: readonly ExerciseProgressPoint[]) => points.length > 0 && points.every((point) => point.topWeightKg === 0);

/**
 * The repetitions that the best estimate came from, if that was the day's heaviest set. A day holds only
 * its numbers, not its sets, so this turns the Epley formula around and checks that it fits.
 */
export function repsAtTop({ estimated1RMKg, topWeightKg, bestReps }: ExerciseProgressPoint): number | null {
  if (topWeightKg <= 0) return null;
  const reps = Math.abs(estimated1RMKg - topWeightKg) < 0.011 ? 1 : (estimated1RMKg / topWeightKg - 1) * 30;
  const whole = Math.round(reps);
  return Math.abs(reps - whole) < 0.02 && whole >= 1 && whole <= bestReps ? whole : null;
}

/** The newest day at least a week before the last one; `lastWeek` when that is what people call it. */
export function weekBefore(points: readonly ExerciseProgressPoint[], today: string): { point: ExerciseProgressPoint; lastWeek: boolean } | null {
  const last = points.at(-1);
  const point = last && points.filter((one) => daysApart(one.dateKey, last.dateKey) >= WEEK).at(-1);
  if (!point) return null;
  const ago = daysApart(point.dateKey, today);
  return { point, lastWeek: ago >= WEEK && ago < 2 * WEEK };
}

export interface StrengthGraph {
  graph: LineGraph;
  /** The days shown, and their value in the unit shown. */
  entries: ExerciseProgressPoint[];
  values: number[];
  ghost: Array<number | null> | null;
  /** There is a period before to compare with. */
  ghostReady: boolean;
  target: number;
  /** What is missing to the target, to the half. */
  away: number;
  forecast: Forecast | null;
}

/** Null when the range holds no entry. */
export function strengthGraph({
  lifts,
  range,
  today,
  unit,
  haunted,
  width,
}: {
  lifts: readonly ExerciseProgressPoint[];
  range: StrengthRange;
  today: string;
  unit: WeightUnit;
  haunted: boolean;
  width: number;
}): StrengthGraph | null {
  const days = STRENGTH_DAYS[range];
  const reps = inReps(lifts);
  const valueOf = (point: ExerciseProgressPoint) => (reps ? point.bestReps : displayWeight(point.estimated1RMKg, unit));
  const ago = (point: ExerciseProgressPoint) => daysApart(point.dateKey, today);
  const entries = days === null ? [...lifts] : lifts.filter((point) => ago(point) >= 0 && ago(point) < days);
  if (entries.length === 0) return null;
  const before = days === null ? [] : lifts.filter((point) => ago(point) >= days && ago(point) < 2 * days);

  const values = entries.map(valueOf);
  // Both count days from the start of their own period.
  const ghost =
    haunted && days !== null && before.length
      ? ghostOn(entries.map((point) => days - ago(point)), before.map((point) => ({ day: 2 * days - ago(point), value: valueOf(point) })))
      : null;
  const last = values[values.length - 1];
  const target = nextRound(last, TARGET_EVERY[reps ? 'reps' : unit]);
  const forecast = forecastOf(lifts.map((point) => ({ dateKey: point.dateKey, value: valueOf(point) })), target, today, { within: WITHIN_DAYS });
  const graph = buildLineGraph({
    box: cardBox(width),
    values,
    days: entries.map((point) => daysApart(entries[0].dateKey, point.dateKey)),
    scale: climbScale([...values, ...(ghost ?? []).filter((value): value is number => value !== null)], target, STEPS, MOST_STEPS),
    target,
    ghost,
    forecastDays: forecast?.days ?? null,
  });
  return { graph, entries, values, ghost, ghostReady: before.length > 0, target, away: half(target - half(last)), forecast };
}
