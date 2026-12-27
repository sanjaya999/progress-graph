/** What a task write does to the list on screen before the server answers. Nothing here touches React Native. */
import type { Task } from '@progress-graph/core';

import type { OutboxOp } from './outbox';

export type TaskOp = Extract<OutboxOp, { kind: `task.${string}` }>;

export function applyTaskOp(tasks: readonly Task[], op: TaskOp, at: string): Task[] {
  switch (op.kind) {
    case 'task.create': {
      const { id, title, dateKey, doneAt = null, remindAt = null } = op;
      return [...tasks.filter((task) => task.id !== id), { id, title, dateKey, doneAt, remindAt, createdAt: at, updatedAt: at }];
    }
    case 'task.update':
      return tasks.map((task) => {
        if (task.id !== op.id) return task;
        const next = { ...task, ...op.changes, updatedAt: at };
        // As on the server: a ticked task has no reminder.
        return next.doneAt ? { ...next, remindAt: null } : next;
      });
    case 'task.delete':
      return tasks.filter((task) => task.id !== op.id);
  }
}

/** `tasks` with one put back as it was before a write that could not be stored; undefined takes it out. */
export function restoreTask(tasks: readonly Task[], id: string, before: Task | undefined): Task[] {
  const others = tasks.filter((task) => task.id !== id);
  return before ? [...others, before] : others;
}

/** Of the screens that hold a list, the one the server confirmed last. */
export function freshest<Screen extends { data?: unknown; lastSyncedAt: number | null }>(screens: Iterable<Screen>): Screen | undefined {
  return [...screens]
    .filter((screen) => screen.data !== undefined)
    .sort((a, b) => (b.lastSyncedAt ?? 0) - (a.lastSyncedAt ?? 0))[0];
}
