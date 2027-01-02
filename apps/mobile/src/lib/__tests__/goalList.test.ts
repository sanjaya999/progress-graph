import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextOpen, openFirst, patchGoals } from '../goalList.ts';

const goals = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `g${index + 1}` }));
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

test('goals without an answer come first, each group in the user order', () => {
  assert.deepEqual(ids(openFirst(goals(6), new Set(['g1', 'g3']))), ['g2', 'g4', 'g5', 'g6', 'g1', 'g3']);
  assert.deepEqual(ids(openFirst(goals(3), new Set())), ['g1', 'g2', 'g3']);
  assert.deepEqual(openFirst([], new Set(['g1'])), []);
});

test('an answer opens the next goal without one, then none', () => {
  const list = goals(4);
  assert.equal(nextOpen(list, new Set()), 'g1');
  assert.equal(nextOpen(list, new Set(), 'g1'), 'g2');
  assert.equal(nextOpen(list, new Set(['g2']), 'g1'), 'g3');
  assert.equal(nextOpen(list, new Set(['g2', 'g3', 'g4']), 'g1'), null, 'the one just answered stays closed');
  assert.equal(nextOpen(list, new Set(['g3', 'g4']), 'g2'), 'g1', 'a goal skipped above comes back');
});

test('patchGoals archives or deletes one goal and leaves the rest untouched', () => {
  const goals = [
    { id: 'a', archivedAt: null as string | null },
    { id: 'b', archivedAt: null as string | null },
  ];
  assert.deepEqual(patchGoals(goals, 'a', { archivedAt: '2026-12-03T00:00:00.000Z' }), [
    { id: 'a', archivedAt: '2026-12-03T00:00:00.000Z' },
    { id: 'b', archivedAt: null },
  ]);
  assert.deepEqual(patchGoals(goals, 'a', null), [{ id: 'b', archivedAt: null }]);
  assert.equal(goals[0].archivedAt, null, 'the input list is not changed');
});
