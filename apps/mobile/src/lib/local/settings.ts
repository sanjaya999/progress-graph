/** Preferences, reminders and health, as progress-graph-web's routes answer them. */
import { createReminderSchema, updatePreferencesSchema, updateReminderSchema } from '@progress-graph/core';

import { generateUuid } from '../uuid';
import type { Db } from './db';
import { fail, now, readBody } from './http';
import type { Handler } from './http';
import type { Route } from './router';
import { first, insert, list, removeById, replaceSingle, update } from './store';
import { preferences, reminders } from './tables';
import type { PreferencesRecord, ReminderRecord } from './tables';

const DEFAULT_PREFERENCES: PreferencesRecord = {
  gymEnabled: true,
  nutritionEnabled: true,
  weightUnit: 'kg',
  workoutSchedule: null,
  timeZone: null,
  documentsEnabled: false,
};

async function preferencesFor(db: Db): Promise<PreferencesRecord> {
  return (await first(db, preferences)) ?? { ...DEFAULT_PREFERENCES };
}

const health: Handler = async () => ({ ok: true, timestamp: now() });

const getPreferences: Handler = async ({ db }) => ({ preferences: await preferencesFor(db) });

/** Omitted fields keep their stored or default value; `workoutSchedule: null` clears it. */
const savePreferences: Handler = async (context) => {
  const { db } = context;
  // The body went through JSON, so a field left out is absent, never undefined.
  const saved: PreferencesRecord = { ...(await preferencesFor(db)), ...readBody(updatePreferencesSchema, context) };
  await replaceSingle(db, preferences, saved);
  return { preferences: saved };
};

const listReminders: Handler = async ({ db }) => ({ reminders: await list(db, reminders, 'ORDER BY timeOfDay, createdAt') });

const createReminder: Handler = async (context) => {
  const input = readBody(createReminderSchema, context);
  const reminder: ReminderRecord = {
    id: generateUuid(),
    goalId: input.goalId ?? null,
    title: input.title,
    message: input.message ?? null,
    channel: input.channel,
    timeOfDay: input.timeOfDay,
    daysOfWeek: input.daysOfWeek,
    enabled: input.enabled,
    lastDismissedDate: null,
    email: input.email,
    dateKey: input.dateKey ?? null,
    lastEmailedAt: null,
    createdAt: now(),
  };
  await insert(context.db, reminders, reminder);
  return { reminder };
};

const updateReminder: Handler = async (context) => {
  const reminder = await update(context.db, reminders, context.params.id, readBody(updateReminderSchema, context));
  if (!reminder) fail(404, 'Reminder not found');
  return { reminder };
};

const removeReminder: Handler = async ({ db, params }) => {
  if (!(await removeById(db, reminders, params.id))) fail(404, 'Reminder not found');
  return { ok: true };
};

export const settingsRoutes: Route<Handler>[] = [
  { method: 'GET', pattern: '/api/health', handler: health },
  { method: 'GET', pattern: '/api/preferences', handler: getPreferences },
  { method: 'PUT', pattern: '/api/preferences', handler: savePreferences },
  { method: 'GET', pattern: '/api/reminders', handler: listReminders },
  { method: 'POST', pattern: '/api/reminders', handler: createReminder },
  { method: 'PATCH', pattern: '/api/reminders/:id', handler: updateReminder },
  { method: 'DELETE', pattern: '/api/reminders/:id', handler: removeReminder },
];
