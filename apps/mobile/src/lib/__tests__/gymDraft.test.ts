import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { draftFromWorkout, findLastWorkoutForSplit, templateForSplit } from '../../features/gym/draft.ts';
import type { ServerWorkout, ServerWorkoutSet } from '../api.ts';

let setId = 0;

function set(exerciseId: string, setNumber: number, extra: Partial<ServerWorkoutSet> = {}): ServerWorkoutSet {
  return {
    id: `set-${setId++}`,
    sessionId: 'session',
    exerciseId,
    exerciseName: exerciseId.replace('-', ' '),
    muscleGroup: 'back',
    equipment: 'machine_pull',
    setNumber,
    weightKg: 50,
    reps: 10,
    rpe: null,
    isWarmup: false,
    ...extra,
  };
}

function workout(id: string, title: string, dateKey: string, sets: ServerWorkoutSet[], createdAt?: string): ServerWorkout {
  return {
    id,
    title,
    dateKey,
    createdAt,
    durationMin: null,
    notes: null,
    sets,
    workingSetsCount: sets.filter((s) => !s.isWarmup).length,
    totalVolumeKg: 0,
  };
}

describe('last workout for a split', () => {
  const pullOld = workout('pull-old', 'Pull', '2026-11-19', [set('lat-pulldown', 1)]);
  const pullNew = workout('pull-new', '  pull ', '2026-11-26', [set('seated-row', 1)]);
  const push = workout('push', 'Push', '2026-12-01', [set('chest-press', 1)]);

  test('matches the title ignoring case and surrounding spaces', () => {
    assert.equal(findLastWorkoutForSplit([push, pullOld], ' PULL ')?.id, 'pull-old');
  });

  test('picks the most recent day whatever the list order', () => {
    assert.equal(findLastWorkoutForSplit([pullOld, push, pullNew], 'Pull')?.id, 'pull-new');
    assert.equal(findLastWorkoutForSplit([pullNew, pullOld], 'Pull')?.id, 'pull-new');
  });

  test('breaks a same-day tie by the later save', () => {
    const morning = workout('morning', 'Pull', '2026-11-26', [set('a', 1)], '2026-11-26T08:00:00.000Z');
    const evening = workout('evening', 'Pull', '2026-11-26', [set('b', 1)], '2026-11-26T18:00:00.000Z');
    assert.equal(findLastWorkoutForSplit([evening, morning], 'Pull')?.id, 'evening');
    assert.equal(findLastWorkoutForSplit([morning, evening], 'Pull')?.id, 'evening');
  });

  test('skips workouts without sets', () => {
    const empty = workout('empty', 'Pull', '2026-12-02', []);
    assert.equal(findLastWorkoutForSplit([empty, pullOld], 'Pull')?.id, 'pull-old');
  });

  test('returns null when nothing matches', () => {
    assert.equal(findLastWorkoutForSplit([push, pullOld], 'Legs'), null);
    assert.equal(findLastWorkoutForSplit([], 'Pull'), null);
    assert.equal(findLastWorkoutForSplit([pullOld], '   '), null);
  });
});

describe('template for a split', () => {
  const splits = ['Push', 'Pull', 'Legs', 'Upper', 'Lower'];
  const at = (time: string) => `2026-12-03T${time}:00.000Z`;
  // A pull day saved one exercise at a time, as it really happened.
  const row = workout('row', 'Workout', '2026-12-03', [set('t-bar-row', 1), set('t-bar-row', 2)], at('12:53'));
  const pulldown = workout('pulldown', 'Pull', '2026-12-03', [set('lat-pulldown', 1), set('lat-pulldown', 2)], at('12:59'));
  const curl = workout('curl', 'Precher', '2026-12-03', [set('preacher-curl', 1, { isWarmup: true }), set('preacher-curl', 2)], at('13:16'));
  const push = workout('push', 'Push', '2026-12-03', [set('chest-press', 1)], at('08:00'));
  const lastWeek = workout('last-week', 'Workout', '2026-11-26', [set('shrug', 1)], at('13:00'));

  test('brings back every exercise saved that day, in the order they were saved', () => {
    const template = templateForSplit([curl, push, lastWeek, pulldown, row], 'Pull', splits);
    assert.equal(template?.title, 'Pull');
    assert.equal(template?.dateKey, '2026-12-03');
    const draft = draftFromWorkout(template!, '2026-12-06', 'kg');
    assert.deepEqual(draft.blocks.map((block) => block.exerciseId), ['t-bar-row', 'lat-pulldown', 'preacher-curl']);
    assert.deepEqual(draft.blocks.map((block) => block.sets.length), [2, 2, 2]);
    assert.equal(draft.blocks[2]?.sets[0]?.warmup, true);
  });

  test('leaves out a different split saved the same day', () => {
    const template = templateForSplit([push, pulldown], 'Pull', splits);
    assert.deepEqual(template?.sets.map((s) => s.exerciseId), ['lat-pulldown', 'lat-pulldown']);
  });

  test('returns the workout itself when it is the only one that day', () => {
    assert.equal(templateForSplit([pulldown, lastWeek], 'Pull', splits), pulldown);
  });

  test('returns null when the split was never logged', () => {
    assert.equal(templateForSplit([row, curl], 'Pull', splits), null);
  });
});

describe('draft from a previous workout', () => {
  const previous = workout('pull', ' Pull ', '2026-11-26', [
    set('row', 3, { rpe: 8 }),
    set('pulldown', 1, { isWarmup: true, weightKg: 20 }),
    set('pulldown', 2, { weightKg: 60, reps: 8 }),
    set('row', 4),
    set('curl', 5, { equipment: 'dumbbell', muscleGroup: 'arms' }),
    set('row', 6),
  ]);
  const draft = draftFromWorkout(previous, '2026-12-03', 'lb');

  test('dates the draft today, keeps the title and unit, and starts blank', () => {
    assert.equal(draft.title, 'Pull');
    assert.equal(draft.dateKey, '2026-12-03');
    assert.equal(draft.unit, 'lb');
    assert.equal(draft.duration, '');
    assert.equal(draft.notes, '');
  });

  test('lists each exercise once, in the order it was first trained', () => {
    assert.deepEqual(
      draft.blocks.map((block) => block.exerciseId),
      ['pulldown', 'row', 'curl'],
    );
    const curl = draft.blocks[2]!;
    assert.equal(curl.equipment, 'dumbbell');
    assert.equal(curl.muscleGroup, 'arms');
    assert.equal(curl.name, 'curl');
  });

  test('keeps the set count and warm-up flags with empty inputs', () => {
    assert.deepEqual(
      draft.blocks.map((block) => block.sets.map((s) => s.warmup)),
      [[true, false], [false, false, false], [false]],
    );
    for (const s of draft.blocks.flatMap((block) => block.sets)) {
      assert.deepEqual({ weight: s.weight, reps: s.reps, rpe: s.rpe, done: s.done }, { weight: '', reps: '', rpe: '', done: false });
    }
  });

  test('gives every block and set its own key', () => {
    const keys = draft.blocks.flatMap((block) => [block.key, ...block.sets.map((s) => s.key)]);
    assert.equal(new Set(keys).size, keys.length);
  });
});
