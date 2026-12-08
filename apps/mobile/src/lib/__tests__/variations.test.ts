import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { WorkoutVariation } from '@progress-graph/core';

import {
  defaultVariation,
  exercisesFromSets,
  savedToday,
  scheduleSplits,
  variationsOf,
} from '../../features/gym/variations.ts';
import type { ServerWorkout, ServerWorkoutSet } from '../api.ts';

let setId = 0;

function set(exerciseId: string, setNumber: number, extra: Partial<ServerWorkoutSet> = {}): ServerWorkoutSet {
  return {
    id: `set-${setId++}`,
    sessionId: 'session',
    exerciseId,
    exerciseName: exerciseId,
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

function workout(id: string, title: string, dateKey: string, sets: ServerWorkoutSet[], extra: Partial<ServerWorkout> = {}): ServerWorkout {
  return { id, title, dateKey, durationMin: null, notes: null, sets, workingSetsCount: sets.length, totalVolumeKg: 0, ...extra };
}

function variation(id: string, split: string, name: string, extra: Partial<WorkoutVariation> = {}): WorkoutVariation {
  return { id, split, name, exercises: [], isDefault: false, position: 0, ...extra };
}

describe('variations of a split', () => {
  const pullB = variation('b', 'Pull', 'Pull B', { position: 1 });
  const pullA = variation('a', ' pull', 'Pull A', { position: 0 });
  const push = variation('p', 'Push', 'Push A');

  test('lists only the split’s variations, in their saved order', () => {
    assert.deepEqual(variationsOf([pullB, push, pullA], 'PULL ').map((v) => v.name), ['Pull A', 'Pull B']);
    assert.deepEqual(variationsOf([pullB, pullA], 'Legs'), []);
  });

  test('lists the week’s splits once each, Monday first', () => {
    const rest = { label: 'Pull', isRest: true };
    const week = [rest, { label: 'Push' }, { label: 'Pull' }, { label: ' push ' }, { label: '' }, rest, { label: 'Legs' }];
    assert.deepEqual(scheduleSplits(week), ['Push', 'Pull', 'Workout', 'Legs']);
  });

  test('starts as the default, else the first', () => {
    assert.equal(defaultVariation([pullA, { ...pullB, isDefault: true }])?.id, 'b');
    assert.equal(defaultVariation([pullA, pullB])?.id, 'a');
    assert.equal(defaultVariation([]), null);
  });
});

describe('machines from a workout', () => {
  test('lists each machine once, in training order, counting working and warm-up sets', () => {
    const exercises = exercisesFromSets([
      set('pulldown', 1, { isWarmup: true }),
      set('pulldown', 2),
      set('row', 3),
      set('pulldown', 4),
      set('curl', 5, { isWarmup: true }),
    ]);
    assert.deepEqual(exercises.map((e) => [e.exerciseId, e.sets, e.warmupSets]), [
      ['pulldown', 2, 1],
      ['row', 1, 0],
      ['curl', 1, 1],
    ]);
  });
});

describe('today’s workout of a split', () => {
  const pullA = variation('a', 'Pull', 'Pull A');
  const today = '2026-12-06';

  test('finds today’s workout of the split by its variation or its title, latest first', () => {
    const asVariation = workout('v', 'Back day', today, [], { variationId: 'a', createdAt: `${today}T10:00:00Z` });
    const byTitle = workout('t', ' pull ', today, [], { createdAt: `${today}T09:00:00Z` });
    const yesterday = workout('y', 'Pull', '2026-12-05', []);
    const otherSplit = workout('o', 'Push', today, [], { createdAt: `${today}T11:00:00Z` });
    assert.equal(savedToday([byTitle, asVariation, yesterday, otherSplit], today, 'Pull', [pullA])?.id, 'v');
    assert.equal(savedToday([byTitle, yesterday], today, 'Pull', [pullA])?.id, 't');
    assert.equal(savedToday([yesterday, otherSplit], today, 'Pull', [pullA]), null);
  });

  test('ignores a workout of another split’s variation, whatever its title', () => {
    const legsDay = workout('l', 'Pull', today, [], { variationId: 'legs-a' });
    assert.equal(savedToday([legsDay], today, 'Pull', [pullA]), null);
  });
});
