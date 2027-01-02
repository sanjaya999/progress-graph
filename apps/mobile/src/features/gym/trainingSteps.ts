/**
 * Training one set at a time: which row comes next, where a set starts from, and what a step of the
 * big buttons does. Rows and saving are those of today.ts and workoutClock.ts. Type-only imports and
 * extensions keep this module loadable by the node test runner.
 */
import type { PreviousExerciseSets, WeightUnit } from '@progress-graph/core';

import { parseDecimal } from './draft.ts';
import type { DraftBlock, DraftSet } from './draft';
import type { TodaySet } from './today';

/** One set of today: its machine, its place there, and its row. */
export interface Place {
  block: DraftBlock;
  /** Among all rows of the machine, warm-ups first. */
  index: number;
  set: DraftSet;
}

export function placeOf(blocks: readonly DraftBlock[], setKey: string | null): Place | null {
  for (const block of blocks) {
    const index = block.sets.findIndex((set) => set.key === setKey);
    if (index >= 0) return { block, index, set: block.sets[index] };
  }
  return null;
}

/** The first open row after `afterSetKey`, wrapping to the top for sets skipped earlier: the set `nextSet` names. Null once every set is done. */
export function nextPlace(blocks: readonly DraftBlock[], afterSetKey: string): Place | null {
  const order = blocks.flatMap((block) => block.sets.map((set, index) => ({ block, index, set })));
  const from = order.findIndex((place) => place.set.key === afterSetKey) + 1;
  return [...order.slice(from), ...order.slice(0, from)].find((place) => !place.set.done) ?? null;
}

/** Where a tap on a machine leads: its first open set, or its first one when all are done. */
export const entryOf = (block: DraftBlock): DraftSet | undefined => block.sets.find((set) => !set.done) ?? block.sets[0];

/** Kilograms closer than this are the same weight; a pound typed and turned back is not exact. */
const SAME_KG = 0.01;

/**
 * Last time's sets, with the weight just lifted carried on to the sets still to do. Somebody who put
 * more on the bar than last time keeps it there; who lifted what they did last time follows that.
 */
export function carriedPrevious(
  blocks: readonly DraftBlock[],
  sets: readonly TodaySet[],
  previous: Record<string, PreviousExerciseSets>,
): Record<string, PreviousExerciseSets> {
  let carried = previous;
  for (const { exerciseId } of blocks) {
    const last = previous[exerciseId];
    const done = sets.filter((set) => set.exerciseId === exerciseId && !set.isWarmup);
    const lifted = done.at(-1)?.weightKg;
    const then = last?.sets[done.length - 1]?.weightKg;
    if (lifted === undefined || then === undefined || Math.abs(lifted - then) < SAME_KG || last.sets.length <= done.length) continue;
    carried = { ...carried, [exerciseId]: { ...last, sets: last.sets.map((set, index) => (index < done.length ? set : { ...set, weightKg: lifted })) } };
  }
  return carried;
}

/** What one step of the weight is worth. */
export const WEIGHT_STEP: Readonly<Record<WeightUnit, number>> = { kg: 2.5, lb: 5 };
const MOST_WEIGHT: Readonly<Record<WeightUnit, number>> = { kg: 2000, lb: 4400 };
const MOST_REPS = 1000;

/** One step more or less, never under 0. A weight from the other unit, such as 132.28 lb, lands on a half. */
export function stepWeight(text: string, way: 1 | -1, unit: WeightUnit): string {
  const next = Math.max(0, Math.min(MOST_WEIGHT[unit], (parseDecimal(text) ?? 0) + way * WEIGHT_STEP[unit]));
  const quarter = Math.round(next * 4) / 4;
  return String(Math.abs(next - quarter) < 1e-6 ? quarter : Math.round(next * 2) / 2);
}

/** One more or less, never under 1. */
export function stepReps(text: string, way: 1 | -1): string {
  const now = Math.floor(parseDecimal(text) ?? 0);
  return String(Math.max(1, Math.min(MOST_REPS, now + way)));
}

/** What a weight field keeps of the typing: digits and one decimal point. */
export function typedWeight(text: string): string {
  const [whole, ...rest] = text.replace(/,/g, '.').replace(/[^\d.]/g, '').split('.');
  return (rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole).slice(0, 7);
}
export const typedReps = (text: string) => text.replace(/\D/g, '').slice(0, 4);

/** The efforts to tap. */
export const EFFORTS = [6, 7, 8, 9, 10] as const;

/** A tap chooses an effort and takes it away again. `half`, a long press, makes it a half more; there is none above 10. */
export function pickEffort(now: string, effort: number, half: boolean): string {
  const picked = half && effort < 10 ? effort + 0.5 : effort;
  const held = parseDecimal(now);
  return held !== null && (half ? held === picked : Math.floor(held) === effort) ? '' : String(picked);
}

/** Minutes of a workout, from 1 on; null before it began, or once the clock is clearly stale. */
export function minutesOf(startedAt: number | null, now: number): number | null {
  if (startedAt === null) return null;
  const minutes = Math.max(1, Math.round((now - startedAt) / 60_000));
  return minutes > 1440 ? null : minutes;
}
