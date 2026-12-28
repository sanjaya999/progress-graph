/** One-time tasks and their writes. Every screen shows the same list, also while changes wait for a connection. */
import type { Task } from '@progress-graph/core';
import { useEffect, useMemo, useRef } from 'react';

import { ApiError, api, errorMessage } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import type { Resource } from '../../lib/hooks';
import { cancelTaskReminder } from '../../lib/notifications';
import { outbox } from '../../lib/sync';
import { applyTaskOp, freshest, restoreTask, withTaskDefaults } from '../../lib/taskList';
import type { TaskOp } from '../../lib/taskList';

interface TaskList {
  tasks: Task[];
  /** False when the server is from before tasks. */
  supported: boolean;
}

type Mounted = Pick<Resource<TaskList>, 'data' | 'lastSyncedAt' | 'mutate'>;
const mounted = new Set<Mounted>();

/**
 * Changes the list on every screen. A tab in the background may hold an older one, which would
 * replace the stored list with it, so all of them take the freshest.
 */
function show(change: (tasks: Task[]) => Task[]) {
  const list = freshest(mounted)?.data;
  if (!list) return;
  const next = { ...list, tasks: change(list.tasks) };
  mounted.forEach((screen) => {
    screen.mutate(() => next);
    // Until it draws again, for a second change right after this one.
    if (screen.data) screen.data = next;
  });
}

export function useTasks() {
  const resource = useResource<TaskList>('tasks', () =>
    api.tasks.list().then(
      ({ tasks }) => ({ tasks, supported: true }),
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return { tasks: [], supported: false };
        throw error;
      },
    ),
  );
  const { mutate, data: stored, lastSyncedAt } = resource;
  const data = useMemo(() => stored && { ...stored, tasks: stored.tasks.map(withTaskDefaults) }, [stored]);
  const screen = useRef<Mounted>({ data, lastSyncedAt, mutate }).current;
  useEffect(() => {
    Object.assign(screen, { data, lastSyncedAt, mutate });
  }, [screen, data, lastSyncedAt, mutate]);
  useEffect(() => {
    mounted.add(screen);
    return () => {
      mounted.delete(screen);
    };
  }, [screen]);
  return {
    ...resource,
    data,
    tasks: data?.tasks ?? [],
    openCount: data?.tasks.filter((task) => !task.doneAt).length ?? 0,
    /** Until the server has answered once, and when it has no tasks, everything about them stays hidden. */
    available: Boolean(data?.supported),
  };
}

export type TaskState = ReturnType<typeof useTasks>;

/** Whether the notification on this phone no longer holds. A new one is set once the server has the change. */
function dropsReminder(op: TaskOp, before: Task): boolean {
  if (op.kind !== 'task.update') return true;
  const { doneAt, dateKey = before.dateKey, remindAt = before.remindAt } = op.changes;
  return Boolean(doneAt) || dateKey !== before.dateKey || remindAt !== before.remindAt;
}

/**
 * Shows a write at once and queues it for the server, so it survives being offline. Rejects, with
 * the list put back, only when it could not be stored on the phone.
 */
export async function writeTask(op: TaskOp, before?: Task): Promise<void> {
  show((tasks) => applyTaskOp(tasks, op, new Date().toISOString()));
  // The phone may be offline for a while; a notification for a task that is done must not wait for that.
  if (before?.remindAt && dropsReminder(op, before)) void cancelTaskReminder(before.id).catch(() => {});
  try {
    await outbox.enqueue(op);
  } catch (error) {
    show((tasks) => restoreTask(tasks, op.id, before));
    throw error;
  }
}

export function setTaskDone(task: Task, done: boolean): void {
  haptics.tap();
  const changes = { doneAt: done ? new Date().toISOString() : null };
  writeTask({ kind: 'task.update', id: task.id, label: task.title, changes }, task).catch((error) => {
    haptics.error();
    toast(errorMessage(error), { alert: true });
  });
}
