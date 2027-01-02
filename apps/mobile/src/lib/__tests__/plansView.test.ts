import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';

const { archivedGoals, coverAt, emptyText, goalCount, goingGoals, progressOf } = await import('../plansView.ts');

const TODAY = '2027-01-01';
const goal = (id: string, fields: Partial<Goal> = {}): Goal => ({
  id, title: id, category: 'General', cadence: 'daily', weight: 5, collectionId: null, onDate: null, createdAt: '2026-12-01T00:00:00.000Z', archivedAt: null, ...fields,
});
const once = (id: string, onDate: string, fields: Partial<Goal> = {}) => goal(id, { onDate, createdAt: `${onDate}T12:00:00.000Z`, archivedAt: `${onDate}T12:00:00.000Z`, ...fields });
const ALL = [
  goal('journal', { weight: 2 }), goal('read', { weight: 8, collectionId: 'study' }), goal('cards', { collectionId: 'study' }), goal('stretch'),
  goal('run', { cadence: 'weekly', weight: 8 }), goal('book', { cadence: 'monthly', collectionId: 'study' }),
  goal('shower', { archivedAt: '2026-12-20T00:00:00.000Z' }),
  once('plants', TODAY), once('dentist', '2027-01-02'), once('form', '2026-12-30'),
];
const ids = (goals: Goal[]) => goals.map(({ id }) => id);

test('the goals worth most come first and the rest keep their order', () => {
  assert.deepEqual(ids(goingGoals(ALL, TODAY)), ['read', 'run', 'cards', 'stretch', 'book', 'plants', 'dentist', 'journal']);
  assert.deepEqual(ids(goingGoals(ALL, TODAY, 'study')), ['read', 'cards', 'book']);
});

test('a one-day goal goes on until its day is over, and is never archived', () => {
  assert.ok(!ids(goingGoals(ALL, TODAY)).includes('form'));
  assert.ok(ids(goingGoals(ALL, '2026-12-30')).includes('form'));
  assert.deepEqual(ids(archivedGoals(ALL, 'daily')), ['shower']);
  assert.deepEqual(archivedGoals(ALL, 'once'), []);
  assert.deepEqual(archivedGoals(ALL, 'daily', 'study'), []);
});

test('a cover counts what is done in its own period', () => {
  const statuses = new Map<string, RecordedCheckInStatus>([['read', 'done'], ['cards', 'semi_done'], ['journal', 'done'], ['run', 'not_done'], ['plants', 'done'], ['shower', 'done'], ['form', 'done']]);
  const all = goingGoals(ALL, TODAY);
  assert.deepEqual(progressOf(all, statuses, 'daily'), { done: 2, total: 4 });
  assert.deepEqual(progressOf(all, statuses, 'weekly'), { done: 0, total: 1 });
  assert.deepEqual(progressOf(all, statuses, 'once'), { done: 1, total: 2 });
  assert.deepEqual(progressOf(goingGoals(ALL, TODAY, 'study'), statuses, 'weekly'), { done: 0, total: 0 });
});

test('the words around them', () => {
  assert.equal(goalCount(1), '1 goal');
  assert.equal(goalCount(0), '0 goals');
  assert.equal(emptyText('weekly'), 'No weekly goals yet');
  assert.equal(emptyText('once', 'Language study'), 'No one-day goals in Language study yet');
});

test('the cover in front is the nearest one, also past both ends', () => {
  assert.equal(coverAt(0, 280, 3), 0);
  assert.equal(coverAt(150, 280, 3), 1);
  assert.equal(coverAt(700, 280, 3), 2);
  assert.equal(coverAt(-30, 280, 3), 0);
});
