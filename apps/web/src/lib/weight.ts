import { addDays, computeWeightSeries } from '@progress-graph/core';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { getDb } from '@/db';
import { weightLogs } from '@/db/schema';
import { inclusiveDayCount } from './dates';
import { publicRecord } from './records';

function seriesInput(row: typeof weightLogs.$inferSelect) {
  return { ...publicRecord(row), createdAt: row.createdAt.toISOString() };
}

export async function weightHistory(userId: string, endDateKey: string, startDateKey?: string) {
  const first = startDateKey && (startDateKey < '0000-01-07' ? '0000-01-01' : addDays(startDateKey, -6));
  const all = await getDb().select().from(weightLogs).where(and(
    eq(weightLogs.userId, userId),
    lte(weightLogs.dateKey, endDateKey),
    first ? gte(weightLogs.dateKey, first) : undefined,
  )).orderBy(asc(weightLogs.dateKey));

  const dates = all.length ? inclusiveDayCount(all[0].dateKey, all[all.length - 1].dateKey) : 0;
  return {
    weightLogs: all.filter((entry) => !startDateKey || entry.dateKey >= startDateKey).map(publicRecord),
    series: computeWeightSeries(all.map(seriesInput), dates).filter((entry) => !startDateKey || entry.dateKey >= startDateKey),
  };
}

export async function latestWeightFor(userId: string, dateKey: string) {
  // The latest seven distinct readings contain every reading in the latest
  // weigh-in's seven-day averaging window, even when there are gaps.
  const rows = await getDb().select().from(weightLogs).where(and(
    eq(weightLogs.userId, userId), lte(weightLogs.dateKey, dateKey),
  )).orderBy(desc(weightLogs.dateKey)).limit(7);
  return computeWeightSeries(rows.map(seriesInput), 1).at(-1) ?? null;
}
