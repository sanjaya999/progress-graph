import assert from 'node:assert/strict';
import { test } from 'node:test';

import { invalidates } from '../invalidation.ts';
import type { OutboxOp } from '../outbox.ts';

const checkIn: OutboxOp = { kind: 'checkin.upsert', goalId: 'g', periodKey: '2026-12-03', status: 'done' };
const water: OutboxOp = { kind: 'water.add', id: 'w', dateKey: '2026-12-03', amountMl: 250 };

test('a check-in reloads goals, scores and streaks but never food, weight, notes or the gym', () => {
  for (const key of ['goals:2026-12-03', 'plans', 'collections:2026-12-03', 'collection:c1:2026-12-03', 'chart:2026-12-03:30d:all:all', 'streak:2026-12-03']) {
    assert.equal(invalidates([checkIn], key), true, key);
  }
  for (const key of ['nutrition:2026-12-03', 'weight:30d', 'note:2026-12-03', 'gym:2026-12-03:30d', 'gym-workouts', 'nutrition-foods', 'reminders']) {
    assert.equal(invalidates([checkIn], key), false, key);
  }
});

test('water reloads the nutrition day and the summaries that report it, not goals', () => {
  assert.equal(invalidates([water], 'nutrition:2026-12-03'), true);
  assert.equal(invalidates([water], 'streak:2026-12-03'), true);
  assert.equal(invalidates([water], 'goals:2026-12-03'), false);
});

test('a weigh-in also reloads the nutrition day, which carries it', () => {
  const saved: OutboxOp = { kind: 'weight.save', dateKey: '2026-12-03', weightKg: 80 };
  const removed: OutboxOp = { kind: 'weight.remove', dateKey: '2026-12-03' };
  for (const weight of [saved, removed]) {
    assert.equal(invalidates([weight], 'weight:90d'), true);
    assert.equal(invalidates([weight], 'nutrition:2026-12-03'), true);
  }
});

test('a batch reloads what any of its ops touch', () => {
  assert.equal(invalidates([water, checkIn], 'goals:2026-12-03'), true);
  assert.equal(invalidates([], 'goals:2026-12-03'), false);
});

test('a task queued by an older app reloads goals, scores and reminders', () => {
  const tick: OutboxOp = { kind: 'task.update', id: 't', label: 'Call the bank', changes: { doneAt: '2026-12-03T10:00:00.000Z' } };
  for (const key of ['reminders', 'goals:2026-12-03', 'plans', 'chart:2026-12-03:30d:all:all', 'streak:2026-12-03', 'collections:2026-12-03']) {
    assert.equal(invalidates([tick], key), true, key);
  }
  assert.equal(invalidates([tick], 'water:2026-12-03'), false);
});
