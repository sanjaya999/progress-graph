import assert from 'node:assert/strict';
import { test } from 'node:test';

import { STARTER_EXERCISES } from '../../../../../packages/core/src/exercises.ts';
import { BODIES, MUSCLES } from '../body.ts';
import { EXERCISE_MUSCLES, GROUP_MUSCLES, MUSCLE_NAME, bestSide, heatOf, rankedMuscles, setCount, setsPerMuscle, worksOf, worksTogether } from '../muscles.ts';

const set = (exerciseId: string, { isWarmup = false, muscleGroup = 'back' as const } = {}) => ({ exerciseId, exerciseName: exerciseId, muscleGroup, isWarmup });

test('every exercise of the catalogue has its muscles, and nothing else does', () => {
  assert.deepEqual(Object.keys(EXERCISE_MUSCLES).sort(), STARTER_EXERCISES.map(({ id }) => id).sort());
});

test('every muscle named is one of the body, main or helping but never both', () => {
  const known = new Set<string>(MUSCLES);
  for (const [id, [main, helping]] of Object.entries(EXERCISE_MUSCLES)) {
    assert.ok(main.length > 0, id);
    assert.ok([...main, ...helping].every((muscle) => known.has(muscle)), id);
    assert.equal(new Set([...main, ...helping]).size, main.length + helping.length, id);
  }
  assert.deepEqual(Object.values(GROUP_MUSCLES).flat().sort(), [...MUSCLES].sort());
  assert.deepEqual(Object.keys(MUSCLE_NAME).sort(), [...MUSCLES].sort());
});

test('a muscle is drawn on the side it is shown from', () => {
  for (const muscle of MUSCLES) assert.ok(BODIES.man[bestSide(muscle)].parts.some((part) => part.muscle === muscle), muscle);
});

test('an exercise somebody made lights up its group', () => {
  assert.deepEqual(worksOf('my-own-machine', 'core'), [['abs', 'obliques'], []]);
  assert.deepEqual(worksOf('constructor', 'chest'), [['chest'], []]);
});

test('together, a muscle that is main in one exercise is main', () => {
  const [main, helping] = worksTogether([{ exerciseId: 'lat-pulldown-machine', muscleGroup: 'back' }, { exerciseId: 'barbell-curl', muscleGroup: 'arms' }]);
  assert.deepEqual([...main].sort(), ['biceps', 'lats']);
  assert.deepEqual([...helping].sort(), ['forearm', 'rear-delts', 'upper-back']);
});

test('a main muscle gets the whole set, a helping one half, warm-ups nothing', () => {
  const sets = setsPerMuscle([{ dateKey: '2026-12-29', sets: [set('lat-pulldown-machine', { isWarmup: true }), set('lat-pulldown-machine'), set('lat-pulldown-machine'), set('lat-pulldown-machine')] }], '2027-01-01', 7);
  assert.equal(sets.get('lats')?.sets, 3);
  assert.equal(sets.get('biceps')?.sets, 1.5);
  assert.equal(sets.get('biceps')?.work[0].helps, true);
  assert.equal(sets.get('chest'), undefined);
});

test('a week is today and the six days before, and the last day counts whatever the order', () => {
  const on = (dateKey: string) => ({ dateKey, sets: [set('barbell-curl')] });
  const sets = setsPerMuscle([on('2026-12-27'), on('2027-01-01'), on('2026-12-26'), on('2026-12-25'), on('2027-01-02')], '2027-01-01', 7);
  assert.equal(sets.get('biceps')?.sets, 3);
  assert.equal(sets.get('biceps')?.last, '2027-01-01');
});

test('most sets first, and equal ones in the order of the names', () => {
  const sets = setsPerMuscle([{ dateKey: '2027-01-01', sets: [set('barbell-curl')] }], '2027-01-01', 7);
  const ranked = rankedMuscles(sets);
  assert.deepEqual(ranked.slice(0, 3), ['biceps', 'forearm', 'chest']);
  assert.equal(ranked.at(-1), 'abs');
});

test('the steps of the map', () => {
  assert.deepEqual([0, 0.5, 3.5, 4, 7.5, 8, 11.5, 12, 40].map((sets) => heatOf(sets, 12)), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepEqual([1, 0, 4.5].map(setCount), ['1 set', '0 sets', '4.5 sets']);
});
