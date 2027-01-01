import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GOAL_FOLD_LIMIT, GOAL_PREVIEW, nextOpen, openFirst, patchGoals, planGoalList } from '../goalList.ts';

const goals = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `g${index + 1}` }));
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

test('a short list shows every goal in the user order, with no fold', () => {
  const plan = planGoalList(goals(GOAL_FOLD_LIMIT), new Set(['g1', 'g2']), false);
  assert.deepEqual(ids(plan.rows), ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
  assert.equal(plan.hidden, 0);
  assert.equal(plan.foldable, false);
});

test('an empty list plans no rows', () => {
  assert.deepEqual(planGoalList([], new Set(), false), { rows: [], hidden: 0, foldable: false });
});

test('a long folded list previews the goals still to check in', () => {
  const plan = planGoalList(goals(12), new Set(['g1', 'g2', 'g4']), false);
  assert.deepEqual(ids(plan.rows), ['g3', 'g5', 'g6', 'g7', 'g8']);
  assert.equal(plan.hidden, 12 - GOAL_PREVIEW);
  assert.equal(plan.foldable, true);
});

test('the first long list size hides at least 3 goals', () => {
  const plan = planGoalList(goals(GOAL_FOLD_LIMIT + 1), new Set(), false);
  assert.equal(plan.rows.length, GOAL_PREVIEW);
  assert.equal(plan.hidden, 3);
});

test('expanding keeps the preview rows on top and adds the rest below', () => {
  const answered = new Set(['g1', 'g2', 'g4']);
  const folded = planGoalList(goals(10), answered, false);
  const expanded = planGoalList(goals(10), answered, true);
  assert.deepEqual(ids(expanded.rows).slice(0, GOAL_PREVIEW), ids(folded.rows));
  assert.deepEqual(ids(expanded.rows), ['g3', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g1', 'g2', 'g4']);
  assert.equal(expanded.hidden, 0);
  assert.equal(expanded.foldable, true);
});

test('when every goal is answered the preview falls back to the user order', () => {
  const all = goals(9);
  const plan = planGoalList(all, new Set(ids(all)), false);
  assert.deepEqual(ids(plan.rows), ['g1', 'g2', 'g3', 'g4', 'g5']);
  assert.equal(plan.hidden, 4);
});

test('thirty goals fold to the preview', () => {
  const plan = planGoalList(goals(30), new Set(), false);
  assert.equal(plan.rows.length, GOAL_PREVIEW);
  assert.equal(plan.hidden, 25);
});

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
