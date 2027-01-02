import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { half, inReps, liftsOf, repsAtTop, strengthGraph, weekBefore } = await import('../strength.ts');
const { addDays, estimate1RM } = await import('@progress-graph/core');

const TODAY = '2027-01-01';
const point = (ago: number, kg: number, reps = 8, setCount = 3) => ({
  dateKey: addDays(TODAY, -ago), topWeightKg: kg, estimated1RMKg: estimate1RM(kg, reps), totalVolumeKg: kg * reps * setCount, bestReps: reps, setCount,
});
/** Twice a week, half a kilo more each time. */
const climb = (count: number, from = 40) => Array.from({ length: count }, (_, index) => point((count - 1 - index) * 3.5 | 0, from + index / 2, 1));
const show = (lifts: ReturnType<typeof point>[], options = {}) => strengthGraph({ lifts, range: '90d', today: TODAY, unit: 'kg', haunted: false, width: 358, ...options });

test('the set behind the estimate, when it was the heaviest', () => {
  for (const reps of [1, 5, 8, 12, 15]) assert.equal(repsAtTop(point(0, 57.5, reps)), reps);
  assert.equal(repsAtTop({ ...point(0, 60, 3), estimated1RMKg: estimate1RM(50, 12), bestReps: 12 }), 5, '50 × 12 is worth just what 60 × 5 is');
  assert.equal(repsAtTop({ ...point(0, 60, 3), estimated1RMKg: estimate1RM(52.5, 12), bestReps: 12 }), null);
  assert.equal(repsAtTop(point(0, 0, 12)), null);
});

test('a week before, by the calendar', () => {
  const words = (...agos: number[]) => {
    const found = weekBefore(agos.map((ago) => point(ago, 50)), TODAY);
    return found && [found.point.dateKey, found.lastWeek];
  };
  assert.deepEqual(words(20, 10, 7, 3), ['2026-12-22', true]);
  assert.deepEqual(words(30, 0), ['2026-12-02', false]);
  assert.deepEqual(words(29, 21), ['2026-12-03', false]);
  assert.equal(words(6, 0), null);
  assert.equal(words(), null);
});

test('the next round number with its date, and what is left', () => {
  const view = show(climb(20))!;
  assert.equal(view.target, 55);
  assert.equal(view.away, 5.5);
  assert.ok(view.forecast && view.forecast.dateKey > TODAY);
  assert.ok(view.graph.end);
  assert.equal(show([point(20, 50), point(0, 50)])!.forecast, null);
});

test('pounds have their own round numbers', () => {
  const view = show([point(0, 60, 1)], { unit: 'lb' })!;
  assert.equal(view.values[0], 132.28);
  assert.equal(view.target, 140);
  assert.equal(view.away, 7.5);
});

test('a range holds its own days, and the ghost the same days before', () => {
  const lifts = [point(95, 40, 1), point(50, 50, 1), point(40, 52, 1), point(20, 60, 1), point(5, 62, 1)];
  const month = show(lifts, { range: '30d', haunted: true })!;
  assert.deepEqual(month.values, [60, 62]);
  // Day 10 and 25 of this month, against day 10 and 20 of the one before.
  assert.deepEqual(month.ghost, [50, 52]);
  assert.equal(month.graph.paths.ahead.split('M').length, 3);
  assert.equal(show(lifts, { range: '90d', haunted: true })!.ghostReady, true);
  const all = show(lifts, { range: 'all', haunted: true })!;
  assert.deepEqual([all.ghost, all.ghostReady, all.values.length], [null, false, 5]);
});

test('nothing in the range, and a single entry', () => {
  assert.equal(show([point(95, 40)]), null);
  const one = show([point(0, 60)])!;
  assert.equal(one.graph.count, 1);
  assert.doesNotMatch(Object.values(one.graph.paths).join(''), /NaN|Infinity/);
});

test('without any weight it counts repetitions', () => {
  const lifts = [point(14, 0, 8), point(7, 0, 10), point(0, 0, 11)];
  assert.ok(inReps(lifts) && !inReps([]) && !inReps([...lifts, point(0, 5, 3)]));
  const view = show(lifts)!;
  assert.deepEqual([view.values, view.target, view.away], [[8, 10, 11], 15, 4]);
});

test('today comes from the phone, in place of what the server had', () => {
  const set = (weightKg: number, isWarmup = false) => ({ id: `${weightKg}`, exerciseId: 'row', exerciseName: 'Row', muscleGroup: 'back' as const, equipment: 'barbell' as const, setNumber: 1, weightKg, reps: 8, isWarmup });
  const workout = { id: 'w', title: 'Pull', dateKey: TODAY, sets: [set(20, true), set(60), set(62.5)] };
  const lifts = liftsOf([point(3, 57.5), point(0, 55)], [workout], TODAY, 'row');
  assert.deepEqual(lifts.map((one) => one.topWeightKg), [57.5, 62.5]);
  assert.equal(lifts[1].setCount, 2);
  assert.equal(liftsOf([point(0, 55)], [], TODAY, 'row').length, 0);
});

test('to the half', () => assert.deepEqual([75.2, 75.25, 75.8].map(half), [75, 75.5, 76]));
