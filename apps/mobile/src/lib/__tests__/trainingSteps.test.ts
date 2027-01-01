import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { VariationExercise } from '@progress-graph/core';

import { rowKey, todayBlocks } from '../../features/gym/today.ts';
import type { RowEdit, TodaySet } from '../../features/gym/today.ts';
import { carriedPrevious, entryOf, minutesOf, nextPlace, pickEffort, placeOf, stepReps, stepWeight, typedReps, typedWeight } from '../../features/gym/trainingSteps.ts';
import { matchPrevious, nextSet, prefill } from '../../features/gym/workoutClock.ts';

const kgText = (kg: number) => String(kg);
const machine = (exerciseId: string, sets: number, warmupSets = 0): VariationExercise => ({ exerciseId, exerciseName: exerciseId, muscleGroup: 'back', equipment: 'barbell', sets, warmupSets });
const done = (exerciseId: string, weightKg: number, reps = 8, isWarmup = false): TodaySet => ({ exerciseId, exerciseName: exerciseId, muscleGroup: 'back', equipment: 'barbell', weightKg, reps, rpe: null, isWarmup });
const PLAN = [machine('row', 3, 1), machine('curl', 2)];
const blocksOf = (sets: TodaySet[], edits: Record<string, RowEdit> = {}) => todayBlocks(PLAN, sets, { edits, extra: {} }, kgText);
const key = (exerciseId: string, index: number, warmup = false) => rowKey({ exerciseId, index, warmup });
const last = (...weights: number[]) => ({ dateKey: '2026-12-29', sessionId: 's', sets: weights.map((weightKg) => ({ weightKg, reps: 8 })) });

describe('which set', () => {
  test('follows the one just done and comes back for the skipped ones', () => {
    const blocks = blocksOf([done('curl', 20), done('curl', 20)]);
    assert.equal(nextPlace(blocks, key('curl', 1))?.set.key, key('row', 0, true));
    assert.equal(nextPlace(blocks, '')?.set.key, key('row', 0, true));
    assert.equal(nextPlace(blocks, key('row', 0))?.set.key, key('row', 1));
  });

  test('is always the one the notification names', () => {
    const states = [[], [done('row', 50, 8, true)], [done('row', 50, 8, true), done('row', 60)], [done('curl', 20)], [done('curl', 20), done('curl', 20), done('row', 60)]];
    for (const sets of states) {
      const blocks = blocksOf(sets);
      const draft = { title: '', dateKey: '', duration: '', notes: '', unit: 'kg' as const, blocks, clock: { startedAt: null, rest: null } };
      for (const after of ['', ...blocks.flatMap((block) => block.sets.map((set) => set.key))]) {
        const [place, named] = [nextPlace(blocks, after), nextSet(draft, after, {}, kgText)];
        assert.equal(place?.block.key, named?.blockKey);
      }
    }
  });

  test('is none once all are done', () => {
    const blocks = blocksOf([done('row', 50, 8, true), ...[60, 60, 60].map((kg) => done('row', kg)), done('curl', 20), done('curl', 20)]);
    assert.equal(nextPlace(blocks, key('curl', 1)), null);
    assert.equal(entryOf(blocks[0])?.key, key('row', 0, true));
  });

  test('a row is found by its key', () => {
    const blocks = blocksOf([]);
    assert.deepEqual([placeOf(blocks, key('curl', 1))?.index, placeOf(blocks, 'gone'), placeOf(blocks, null)], [1, null, null]);
    assert.equal(placeOf(blocks, key('row', 0))?.index, 1);
  });
});

describe('where a set starts from', () => {
  const start = (sets: TodaySet[], previous: Parameters<typeof carriedPrevious>[2], index: number, edits = {}) => {
    const blocks = blocksOf(sets, edits);
    return prefill(matchPrevious(blocks[1], carriedPrevious(blocks, sets, previous)), index, kgText);
  };
  test('last time, until the bar holds something else', () => {
    assert.deepEqual(start([], { curl: last(20, 22.5) }, 1), { weight: '22.5', reps: '8' });
    assert.deepEqual(start([done('curl', 20)], { curl: last(20, 22.5) }, 1), { weight: '22.5', reps: '8' });
    assert.deepEqual(start([done('curl', 25, 6)], { curl: last(20, 22.5) }, 1), { weight: '25', reps: '8' });
  });
  test('typing wins over both', () => {
    assert.equal(start([done('curl', 25)], { curl: last(20, 20) }, 1, { [key('curl', 1)]: { weight: '27.5' } }).weight, '27.5');
  });
  test('without a last time it is the set above', () => {
    assert.deepEqual(start([done('curl', 25, 6)], {}, 1), { weight: '25', reps: '6' });
  });
  test('nothing changed keeps the same object, so nothing is drawn again', () => {
    const previous = { curl: last(20, 20) };
    assert.equal(carriedPrevious(blocksOf([done('curl', 20)]), [done('curl', 20)], previous), previous);
  });
  test('a warm-up carries nothing', () => {
    const previous = { row: last(60, 60, 60) };
    const sets = [done('row', 30, 8, true)];
    assert.equal(carriedPrevious(blocksOf(sets), sets, previous), previous);
  });
});

describe('the big buttons', () => {
  test('2.5 kg and 5 lb, never under nothing', () => {
    assert.deepEqual([stepWeight('55', 1, 'kg'), stepWeight('55', -1, 'kg'), stepWeight('1', -1, 'kg'), stepWeight('', 1, 'kg'), stepWeight('24.5', 1, 'kg'), stepWeight('21.25', 1, 'kg')], ['57.5', '52.5', '0', '2.5', '27', '23.75']);
    assert.deepEqual([stepWeight('132.28', 1, 'lb'), stepWeight('135', -1, 'lb')], ['137.5', '130']);
    assert.equal(stepWeight('1999', 1, 'kg'), '2000');
  });
  test('one repetition, never under one', () => {
    assert.deepEqual([stepReps('10', 1), stepReps('1', -1), stepReps('', 1), stepReps('', -1)], ['11', '1', '1', '1']);
  });
  test('what a field keeps of the typing', () => {
    assert.deepEqual(['62,5', '62.5 kg', '1.2.3', '62.555', '.5'].map(typedWeight), ['62.5', '62.5', '1.23', '62.55', '.5']);
    assert.equal(typedReps('1o.2'), '12');
  });
  test('an effort, a half one, and none again', () => {
    assert.deepEqual([pickEffort('', 8, false), pickEffort('8', 8, false), pickEffort('8.5', 8, false), pickEffort('8', 8, true), pickEffort('8.5', 8, true), pickEffort('7', 10, true)], ['8', '', '', '8.5', '', '10']);
  });
});

test('minutes of a workout', () => {
  assert.deepEqual([minutesOf(null, 5), minutesOf(0, 20_000), minutesOf(0, 32 * 60_000), minutesOf(0, 1441 * 60_000)], [null, 1, 32, null]);
});
