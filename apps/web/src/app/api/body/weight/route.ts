import { addDays } from '@progress-graph/core';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { weightLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { inclusiveDayCount } from '@/lib/dates';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { weightInput } from '@/lib/nutrition-schemas';
import { publicRecord } from '@/lib/records';
import { weightHistory } from '@/lib/weight';

const rangeInput = z.strictObject({ range: z.enum(['30d', '90d', 'all']).default('30d') });

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { range } = readQuery(request, rangeInput);
  const latest = await getDb().query.weightLogs.findFirst({
    columns: { dateKey: true },
    where: eq(weightLogs.userId, userId),
    orderBy: desc(weightLogs.dateKey),
  });
  if (!latest) return json({ weightLogs: [], series: [] });

  // Match the core series anchor and include readings from the client's civil
  // day even when that date is still ahead of the server's UTC date.
  const { dateKey } = latest;
  const rangeDays = Math.min(range === '30d' ? 30 : 90, inclusiveDayCount('0000-01-01', dateKey));
  const startDateKey = range === 'all' ? undefined : addDays(dateKey, 1 - rangeDays);
  return json(await weightHistory(userId, dateKey, startDateKey));
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, weightInput);
  const [row] = await getDb().insert(weightLogs).values({ ...input, userId })
    .onConflictDoUpdate({
      target: [weightLogs.userId, weightLogs.dateKey],
      set: { weightKg: input.weightKg },
    }).returning();
  return json({ weightLog: publicRecord(row) });
});
