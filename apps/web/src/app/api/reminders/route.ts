import { createReminderSchema } from '@progress-graph/core';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { reminders } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { json, preflight, readBody } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => {
  const rows = await getDb().query.reminders.findMany({
    where: eq(reminders.userId, userId),
    orderBy: [asc(reminders.timeOfDay), asc(reminders.createdAt)],
  });
  return json({ reminders: rows.map(publicRecord) });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, createReminderSchema);
  const [reminder] = await getDb().insert(reminders).values({
    userId,
    goalId: input.goalId ?? null,
    title: input.title,
    message: input.message ?? null,
    channel: input.channel,
    timeOfDay: input.timeOfDay,
    daysOfWeek: input.daysOfWeek,
    enabled: input.enabled,
  }).returning();
  return json({ reminder: publicRecord(reminder) }, 201);
});
