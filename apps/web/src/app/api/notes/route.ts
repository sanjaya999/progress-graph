import { upsertDailyNoteSchema } from '@progress-graph/core';
import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { dailyNotes } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateQuerySchema, todayKey } from '@/lib/dates';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { dateKey = todayKey() } = readQuery(request, dateQuerySchema);
  const row = await getDb().query.dailyNotes.findFirst({
    where: and(eq(dailyNotes.userId, userId), eq(dailyNotes.dateKey, dateKey)),
  });
  return json({ note: row ? publicRecord(row) : null });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, upsertDailyNoteSchema);
  const [note] = await getDb().insert(dailyNotes).values({ ...input, userId })
    .onConflictDoUpdate({
      target: [dailyNotes.userId, dailyNotes.dateKey],
      set: { content: input.content, updatedAt: sql`now()` },
    }).returning();
  return json({ note: publicRecord(note) });
});
