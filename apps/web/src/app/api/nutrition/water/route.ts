import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { waterLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateQuerySchema, todayKey } from '@/lib/dates';
import { HttpError, json, preflight, readBody, readQuery } from '@/lib/http';
import { waterFor } from '@/lib/nutrition';
import { waterInput } from '@/lib/nutrition-schemas';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { dateKey = todayKey() } = readQuery(request, dateQuerySchema);
  const logs = await waterFor(userId, dateKey);
  return json({ waterLogs: logs.map(publicRecord) });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, waterInput);
  const db = getDb();
  const insert = db.insert(waterLogs).values({ ...input, userId });
  const [row] = await (input.id ? insert.onConflictDoNothing({ target: waterLogs.id }) : insert).returning();
  if (row) return json({ waterLog: publicRecord(row) }, 201);

  const saved = input.id && await db.query.waterLogs.findFirst({
    where: and(eq(waterLogs.id, input.id), eq(waterLogs.userId, userId)),
  });
  if (!saved) throw new HttpError(409, 'Conflict');
  return json({ waterLog: publicRecord(saved) });
});
