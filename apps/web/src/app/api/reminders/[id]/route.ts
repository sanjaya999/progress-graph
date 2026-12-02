import { updateReminderSchema } from '@progress-graph/core';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { reminders } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, updateReminderSchema);
  const [reminder] = await getDb().update(reminders)
    .set(input)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
    .returning();
  if (!reminder) throw new HttpError(404, 'Reminder not found');
  return json({ reminder: publicRecord(reminder) });
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [reminder] = await getDb().delete(reminders)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
    .returning({ id: reminders.id });
  if (!reminder) throw new HttpError(404, 'Reminder not found');
  return json({ ok: true });
});
