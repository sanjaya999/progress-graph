import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { VariationExercise } from '@progress-graph/core';

import { parseRow } from '../../features/gym/draft.ts';
import {
  bestSet,
  editSet,
  freshLocal,
  isTodayLiveActive,
  numberedSets,
  previousForToday,
  restoreLocal,
  rowKey,
  rowRef,
  setsOf,
  shiftEditsOnTick,
  tickDuration,
  tickSet,
  todayBlocks,
  todayMachines,
  untickSet,
} from '../../features/gym/today.ts';
import type { TodaySet } from '../../features/gym/today.ts';
import { exercisesFromSets } from '../../features/gym/variations.ts';
import type { ServerWorkout } from '../api.ts';

const kgText = (kg: number) => String(kg);
const kg = (typed: number) => typed;

function machine(exerciseId: string, sets: number, warmupSets = 0): VariationExercise {
  return { exerciseId, exerciseName: exerciseId, muscleGroup: 'back', equipment: 'machine_pull', sets, warmupSets };
}

function done(exerciseId: string, weightKg: number, reps: number, isWarmup = false): TodaySet {
  return { exerciseId, exerciseName: exerciseId, muscleGroup: 'back', equipment: 'machine_pull', weightKg, reps, rpe: null, isWarmup };
}

const NO_LOCAL = { edits: {}, extra: {} };
const PLAN = [machine('pulldown', 3, 1), machine('row', 2)];

describe('today’s rows', () => {
  test('a fresh day lists the plan’s rows, warm-ups first, none ticked', () => {
    const blocks = todayBlocks(PLAN, [], NO_LOCAL, kgText);
    assert.deepEqual(
      blocks.map((block) => block.sets.map((set) => `${set.warmup ? 'W' : 'S'}${set.done ? '✓' : ''}`)),
      [['W', 'S', 'S', 'S'], ['S', 'S']],
    );
  });

  test('saved sets tick the first rows of their machine and show what was saved', () => {
    const sets = [done('pulldown', 20, 12, true), done('pulldown', 40, 10), done('row', 50, 8)];
    const [pulldown, row] = todayBlocks(PLAN, sets, NO_LOCAL, kgText);
    assert.deepEqual(
      pulldown.sets.map((set) => [set.done, set.weight, set.reps]),
      [[true, '20', '12'], [true, '40', '10'], [false, '', ''], [false, '', '']],
    );
    assert.deepEqual(row.sets.map((set) => set.done), [true, false]);
  });

  test('ticking one machine leaves the other machines’ rows as they were', () => {
    const before = todayBlocks(PLAN, [], NO_LOCAL, kgText);
    const after = todayBlocks(PLAN, tickSet([], PLAN[1], false, { weightKg: 50, reps: 8, rpe: null }), NO_LOCAL, kgText);
    assert.deepEqual(after[0], before[0]);
    assert.equal(after[1].sets.filter((set) => set.done).length, 1);
  });

  test('more sets saved than planned show as extra ticked rows', () => {
    const sets = [done('row', 50, 8), done('row', 50, 8), done('row', 50, 6)];
    const [, row] = todayBlocks(PLAN, sets, NO_LOCAL, kgText);
    assert.equal(row.sets.length, 3);
    assert.ok(row.sets.every((set) => set.done));
  });

  test('a machine trained today but dropped from the plan stays listed with its sets', () => {
    const sets = [done('curl', 12, 10)];
    const machines = todayMachines([PLAN[0]], sets);
    assert.deepEqual(machines.map((m) => m.exerciseId), ['pulldown', 'curl']);
    const curl = todayBlocks(machines, sets, NO_LOCAL, kgText)[1];
    assert.deepEqual(curl.sets.map((set) => set.done), [true]);
  });

  test('typing shows over saved values, and added rows extend a machine', () => {
    const key = rowKey({ exerciseId: 'row', warmup: false, index: 0 });
    const local = { edits: { [key]: { weight: '55' } }, extra: { row: 1 } };
    const [, row] = todayBlocks(PLAN, [done('row', 50, 8)], local, kgText);
    assert.deepEqual([row.sets[0].weight, row.sets[0].reps], ['55', '8']);
    assert.equal(row.sets.length, 3);
  });

  test('row keys round-trip, even for ids with colons', () => {
    const ref = { exerciseId: 'custom:abc', warmup: true, index: 2 };
    assert.deepEqual(rowRef(rowKey(ref)), ref);
    assert.equal(rowRef('nonsense'), null);
  });
});

describe('saving today’s sets', () => {
  test('only ticked sets are saved, numbered machine by machine with warm-ups first', () => {
    let sets: TodaySet[] = [];
    sets = tickSet(sets, PLAN[1], false, { weightKg: 50, reps: 8, rpe: null });
    sets = tickSet(sets, PLAN[0], false, { weightKg: 40, reps: 10, rpe: 8 });
    sets = tickSet(sets, PLAN[0], true, { weightKg: 20, reps: 12, rpe: null });
    const saved = numberedSets(todayMachines(PLAN, sets), sets);
    assert.deepEqual(
      saved.map((set) => [set.setNumber, set.exerciseId, set.isWarmup, set.weightKg]),
      [
        [1, 'pulldown', true, 20],
        [2, 'pulldown', false, 40],
        [3, 'row', false, 50],
      ],
    );
  });

  test('unticking removes only that set; the machine’s later sets move up', () => {
    const sets = [done('pulldown', 40, 10), done('row', 50, 8), done('pulldown', 42, 9), done('pulldown', 44, 8)];
    const left = untickSet(sets, { exerciseId: 'pulldown', warmup: false, index: 1 });
    assert.deepEqual(left.map((set) => [set.exerciseId, set.weightKg]), [['pulldown', 40], ['row', 50], ['pulldown', 44]]);
    assert.deepEqual(untickSet(sets, { exerciseId: 'pulldown', warmup: true, index: 0 }), sets);
  });

  test('unticking the last set leaves an empty list to save', () => {
    assert.deepEqual(untickSet([done('row', 50, 8)], { exerciseId: 'row', warmup: false, index: 0 }), []);
  });

  test('editing a ticked set changes just that set', () => {
    const sets = [done('row', 50, 8), done('row', 50, 8)];
    const edited = editSet(sets, { exerciseId: 'row', warmup: false, index: 1 }, { weightKg: 55, reps: 6, rpe: null });
    assert.deepEqual(edited.map((set) => [set.weightKg, set.reps]), [[50, 8], [55, 6]]);
  });

  test('today’s saved workout comes back as sets in saved order', () => {
    const workout = {
      id: 'w',
      title: 'Pull',
      dateKey: '2026-12-07',
      sets: [
        { ...done('row', 50, 8), id: 'b', sessionId: 'w', setNumber: 2 },
        { ...done('pulldown', 40, 10), id: 'a', sessionId: 'w', setNumber: 1 },
      ],
    } as unknown as ServerWorkout;
    assert.deepEqual(setsOf(workout).map((set) => set.exerciseId), ['pulldown', 'row']);
    assert.deepEqual(setsOf(null), []);
  });

  test('duration runs from the first tick, whole minutes, null under one', () => {
    const start = Date.UTC(2026, 11, 7, 18);
    assert.equal(tickDuration(null, start), null);
    assert.equal(tickDuration(start, start + 20_000), null);
    assert.equal(tickDuration(start, start + 47 * 60_000 + 20_000), 47);
    assert.equal(tickDuration(start, start + 25 * 3_600_000), null);
  });

  test('a row needs whole reps, a weight unless bodyweight, and RPE in half steps', () => {
    const row = (weight: string, reps: string, rpe = '') => ({ weight, reps, rpe });
    assert.deepEqual(parseRow(row('40', '10'), false, kg), { weightKg: 40, reps: 10, rpe: null });
    assert.deepEqual(parseRow(row('', '12'), true, kg), { weightKg: 0, reps: 12, rpe: null });
    assert.ok('error' in parseRow(row('', '10'), false, kg));
    assert.ok('error' in parseRow(row('40', '7.5'), false, kg));
    assert.ok('error' in parseRow(row('40', '10', '8.3'), false, kg));
    assert.deepEqual(parseRow(row('40', '10', '8.5'), false, (typed) => typed / 2), { weightKg: 20, reps: 10, rpe: 8.5 });
  });
});

describe('today on the device', () => {
  test('another day or account starts fresh; a unit change drops only the typing', () => {
    const stored = { ...freshLocal('me', '2026-12-07', 'kg'), split: 'Pull', edits: { k: { weight: '40' } } };
    assert.deepEqual(restoreLocal(stored, 'me', '2026-12-08', 'kg'), freshLocal('me', '2026-12-08', 'kg'));
    assert.deepEqual(restoreLocal(stored, 'you', '2026-12-07', 'kg'), freshLocal('you', '2026-12-07', 'kg'));
    assert.equal(restoreLocal(stored, 'me', '2026-12-07', 'kg'), stored);
    const converted = restoreLocal(stored, 'me', '2026-12-07', 'lb');
    assert.deepEqual([converted.split, converted.edits, converted.unit], ['Pull', {}, 'lb']);
  });

  test('live workout stops once ended, finished, or idle past the window', () => {
    const start = Date.UTC(2026, 11, 8, 18);
    const idleMs = 2 * 60 * 60_000;
    assert.equal(isTodayLiveActive(3, true, start, null, start + 30_000, idleMs), true);
    assert.equal(isTodayLiveActive(3, true, start, undefined, start + 30_000, idleMs), true);
    assert.equal(isTodayLiveActive(3, true, start, start + 20_000, start + 30_000, idleMs), false);
    assert.equal(isTodayLiveActive(3, false, start, null, start + 30_000, idleMs), false);
    assert.equal(isTodayLiveActive(0, true, start, null, start + 30_000, idleMs), false);
    assert.equal(isTodayLiveActive(3, true, start, null, start + idleMs, idleMs), false);
  });
});

describe('planning a day’s machines', () => {
  test('machines trained today list once each, with their set counts', () => {
    const sets = [done('pulldown', 20, 12, true), done('pulldown', 40, 10), done('pulldown', 40, 9), done('row', 50, 8)];
    assert.deepEqual(exercisesFromSets(sets), [machine('pulldown', 2, 1), machine('row', 1)]);
  });

  test('last time’s best is the heaviest set, more reps breaking a tie', () => {
    assert.equal(bestSet(undefined), null);
    const previous = { dateKey: '2026-12-01', sets: [{ weightKg: 40, reps: 10 }, { weightKg: 45, reps: 6 }, { weightKg: 45, reps: 8 }] };
    assert.deepEqual(bestSet(previous), { weightKg: 45, reps: 8 });
  });

  test('previousForToday keeps placeholders after exiting mid-workout and prefers the active variation', () => {
    const makeWorkout = (id: string, dateKey: string, variationId: string | null, weightKg: number): ServerWorkout => ({
      id,
      title: 'Pull',
      dateKey,
      durationMin: 40,
      notes: null,
      variationId,
      createdAt: `${dateKey}T12:00:00Z`,
      sets: [{ id: `${id}-1`, sessionId: id, setNumber: 1, ...done('pulldown', weightKg, 10) }],
      totalVolumeKg: weightKg * 10,
      workingSetsCount: 1,
    });
    const lastByExercise = (pool: readonly ServerWorkout[]) => {
      const out: Record<string, { dateKey: string; sets: Array<{ weightKg: number; reps: number }> }> = {};
      for (const workout of [...pool].sort((a, b) => b.dateKey.localeCompare(a.dateKey))) {
        for (const set of workout.sets) {
          if (out[set.exerciseId]) continue;
          out[set.exerciseId] = { dateKey: workout.dateKey, sets: [{ weightKg: set.weightKg, reps: set.reps }] };
        }
      }
      return out;
    };
    const today = '2026-12-10';
    // Server's previousByExercise already reflects today's saved sets; earlier workout had no variationId.
    const workouts = [
      makeWorkout('w-today', today, 'var-a', 55),
      makeWorkout('w-old', '2026-12-03', null, 50),
    ];
    const serverPrevious = { pulldown: { dateKey: today, sets: [{ weightKg: 55, reps: 10 }] } };
    const result = previousForToday(workouts, serverPrevious, today, 'var-a', lastByExercise);
    assert.deepEqual(result.pulldown, { dateKey: '2026-12-03', sets: [{ weightKg: 50, reps: 10 }] });

    // When this variation has its own earlier session, it beats another variation's newer session.
    const withVar = [
      makeWorkout('w-today', today, 'var-a', 55),
      makeWorkout('w-other', '2026-12-08', 'var-b', 60),
      makeWorkout('w-same', '2026-12-01', 'var-a', 47.5),
    ];
    const preferred = previousForToday(withVar, serverPrevious, today, 'var-a', lastByExercise);
    assert.deepEqual(preferred.pulldown, { dateKey: '2026-12-01', sets: [{ weightKg: 47.5, reps: 10 }] });
  });

  test('shiftEditsOnTick preserves earlier unticked typing when ticking a later row', () => {
    const ref0 = { exerciseId: 'pulldown', warmup: false, index: 0 };
    const ref2 = { exerciseId: 'pulldown', warmup: false, index: 2 };
    const edits = {
      [rowKey(ref0)]: { weight: '20', reps: '5' },
      [rowKey(ref2)]: { weight: '60', reps: '8' },
    };
    const shifted = shiftEditsOnTick(edits, ref2, 0);
    // Row 0 has no pending edit so it displays the saved 60x8, and 20x5 shifts down to row 1.
    assert.equal(shifted[rowKey(ref0)], undefined);
    assert.deepEqual(shifted[rowKey({ exerciseId: 'pulldown', warmup: false, index: 1 })], { weight: '20', reps: '5' });
    assert.equal(shifted[rowKey(ref2)], undefined);
  });
});
