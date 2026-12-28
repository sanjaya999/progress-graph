import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Task } from '@progress-graph/core';

import { applyTaskOp, freshest, restoreTask, withTaskDefaults } from '../taskList.ts';

const AT = '2026-12-07T10:00:00.000Z';
const oldTask = {
  id: 't1', title: 'Call the bank', dateKey: '2026-12-07', doneAt: null, remindAt: '17:00', createdAt: AT, updatedAt: AT,
};

const bank: Task = { ...oldTask, weight: 5, category: 'General', description: null };

test('old cached lists get medium priority, and edits retain their details', () => {
  assert.deepEqual([oldTask].map(withTaskDefaults), [bank]);
  const details = { weight: 8, category: 'Work', description: 'Ask about fees' };
  const [edited] = applyTaskOp([bank], { kind: 'task.update', id: bank.id, label: bank.title, changes: details }, AT);
  const [renamed] = applyTaskOp([edited], { kind: 'task.update', id: bank.id, label: bank.title, changes: { title: 'Call' } }, AT);
  assert.deepEqual(renamed, { ...bank, ...details, title: 'Call' });
});

test('a new task shows at once, and a repeat of the same write keeps one', () => {
  const op = { kind: 'task.create', id: 't2', title: 'Buy a gift', dateKey: '2026-12-08' } as const;
  const once = applyTaskOp([bank], op, AT);
  assert.deepEqual(once[1], { weight: 5, category: 'General', description: null, id: 't2', title: 'Buy a gift', dateKey: '2026-12-08', doneAt: null, remindAt: null, createdAt: AT, updatedAt: AT });
  assert.deepEqual(applyTaskOp(once, op, AT), once);
});

test('a tick takes the reminder away, and undoing it brings back only the task', () => {
  const [ticked] = applyTaskOp([bank], { kind: 'task.update', id: 't1', label: '', changes: { doneAt: AT } }, AT);
  assert.deepEqual([ticked.doneAt, ticked.remindAt], [AT, null]);
  const [open] = applyTaskOp([ticked], { kind: 'task.update', id: 't1', label: '', changes: { doneAt: null } }, AT);
  assert.deepEqual([open.doneAt, open.remindAt], [null, null]);
});

test('a write that could not be stored is put back', () => {
  const gone = applyTaskOp([bank], { kind: 'task.delete', id: 't1', label: '' }, AT);
  assert.deepEqual(gone, []);
  assert.deepEqual(restoreTask(gone, 't1', bank), [bank]);
  assert.deepEqual(restoreTask([bank], 't1', undefined), []);
});

test('a tab in the background never replaces a newer list with its own', () => {
  const plans = { data: [], lastSyncedAt: 1 };
  const today = { data: [bank], lastSyncedAt: 2 };
  assert.equal(freshest([plans, today]), today);
  assert.equal(freshest([today, plans]), today);
  // Never loaded, or only read from the phone.
  assert.equal(freshest([{ data: undefined, lastSyncedAt: null }, { data: [bank], lastSyncedAt: null }])?.data?.length, 1);
  assert.equal(freshest([]), undefined);
});
