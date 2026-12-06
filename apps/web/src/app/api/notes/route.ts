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
  const { dateKey, content, gratitude } = await readBody(request, upsertDailyNoteSchema);
  // Only the fields sent are written, so saving gratitude never clears the reflection.
  const [note] = await getDb().insert(dailyNotes).values({ userId, dateKey, content: content ?? '', gratitude })
    .onConflictDoUpdate({
      target: [dailyNotes.userId, dailyNotes.dateKey],
      set: {
        ...(content === undefined ? {} : { content }),
        ...(gratitude === undefined ? {} : { gratitude }),
        updatedAt: sql`now()`,
      },
    }).returning();
  return json({ note: publicRecord(note) });
});
