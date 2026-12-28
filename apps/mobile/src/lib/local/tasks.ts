/** One-time tasks, as progress-graph-web's routes answer them. */
import { DONE_TASKS_LISTED, MAX_OPEN_TASKS, TASK_DEFAULTS, createTaskSchema, updateTaskSchema } from '@progress-graph/core';
import type { Task } from '@progress-graph/core';

import { generateUuid } from '../uuid';
import type { Db } from './db';
import { fail, now, readBody } from './http';
import type { Handler } from './http';
import type { Route } from './router';
import { byId, first, insert, list, remove, removeById, update } from './store';
import { reminders, tasks } from './tables';
import type { TaskRecord } from './tables';

/**
 * Brings a task's one-off reminder in line with the saved task and returns its time. A ticked task
 * has none; a moved or renamed one takes it along; undefined leaves the time as it is.
 */
async function saveReminder(db: Db, task: TaskRecord, remindAt: string | null | undefined): Promise<string | null> {
  const saved = await first(db, reminders, 'WHERE goalId = ?', task.id);
  if (task.doneAt || remindAt === null) {
    await remove(db, reminders, 'WHERE goalId = ?', task.id);
    return null;
  }
  const changes = { title: task.title, dateKey: task.dateKey, ...(remindAt ? { timeOfDay: remindAt, enabled: true } : {}) };
  if (saved) return (await update(db, reminders, saved.id, changes))?.timeOfDay ?? null;
  if (!remindAt) return null;
  await insert(db, reminders, {
    id: generateUuid(),
    goalId: task.id,
    title: task.title,
    message: null,
    channel: 'goal',
    timeOfDay: remindAt,
    daysOfWeek: [],
    enabled: true,
    lastDismissedDate: null,
    email: false,
    dateKey: task.dateKey,
    lastEmailedAt: null,
    createdAt: now(),
  });
  return remindAt;
}

const listTasks: Handler = async ({ db }) => {
  const open = await list(db, tasks, 'WHERE doneAt IS NULL ORDER BY dateKey, createdAt');
  const done = await list(db, tasks, 'WHERE doneAt IS NOT NULL ORDER BY doneAt DESC LIMIT ?', DONE_TASKS_LISTED);
  const times = new Map((await list(db, reminders, 'WHERE goalId IS NOT NULL AND enabled = 1')).map((row) => [row.goalId, row.timeOfDay]));
  return { tasks: [...open, ...done].map((task): Task => ({ ...task, remindAt: times.get(task.id) ?? null })) };
};

/** The same id again answers with the saved task. */
const createTask: Handler = async (context) => {
  const { db } = context;
  const { id = generateUuid(), doneAt = null, remindAt, ...input } = readBody(createTaskSchema, context);
  let task = await byId(db, tasks, id);
  if (!task) {
    const open = await list(db, tasks, 'WHERE doneAt IS NULL');
    if (!doneAt && open.length >= MAX_OPEN_TASKS) fail(422, `You can have ${MAX_OPEN_TASKS} open tasks`);
    task = { ...TASK_DEFAULTS, ...input, id, doneAt, createdAt: now(), updatedAt: now() };
    await insert(db, tasks, task);
  }
  return { task: { ...task, remindAt: await saveReminder(db, task, remindAt ?? undefined) } };
};

const updateTask: Handler = async (context) => {
  const { db, params } = context;
  const { remindAt, ...input } = readBody(updateTaskSchema, context);
  const task = await update(db, tasks, params.id, { ...input, updatedAt: now() });
  if (!task) return fail(404, 'Task not found');
  return { task: { ...task, remindAt: await saveReminder(db, task, remindAt) } };
};

const removeTask: Handler = async ({ db, params }) => {
  if (!(await removeById(db, tasks, params.id))) fail(404, 'Task not found');
  await remove(db, reminders, 'WHERE goalId = ?', params.id);
  return { ok: true };
};

export const taskRoutes: Route<Handler>[] = [
  { method: 'GET', pattern: '/api/tasks', handler: listTasks },
  { method: 'POST', pattern: '/api/tasks', handler: createTask },
  { method: 'PATCH', pattern: '/api/tasks/:id', handler: updateTask },
  { method: 'DELETE', pattern: '/api/tasks/:id', handler: removeTask },
];
