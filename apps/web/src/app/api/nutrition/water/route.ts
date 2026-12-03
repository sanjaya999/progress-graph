import { getDb } from '@/db';
import { waterLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateQuerySchema, todayKey } from '@/lib/dates';
import { json, preflight, readBody, readQuery } from '@/lib/http';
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
  const [row] = await getDb().insert(waterLogs).values({ ...input, userId }).returning();
  return json({ waterLog: publicRecord(row) }, 201);
});
