import { z } from 'zod';
import { historyStart, momentumFor, nutritionTrendFor, recentNotes } from '@/lib/analytics';
import { authenticated } from '@/lib/auth';
import { dateKeySchema, todayKey } from '@/lib/dates';
import { cadences } from '@/lib/goals';
import { json, preflight, readQuery } from '@/lib/http';
import { weightHistory } from '@/lib/weight';

const query = z.strictObject({
  range: z.enum(['7d', '30d', '90d', 'all']).default('30d'),
  cadence: z.enum(['all', ...cadences]).default('all'),
  dateKey: dateKeySchema.optional(),
});

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { range, cadence, dateKey = todayKey() } = readQuery(request, query);
  const startDateKey = historyStart(dateKey, range);
  const [{ points, summary }, nutritionTrend, { series: weightSeries }, dailyNotes] = await Promise.all([
    momentumFor(userId, dateKey, range, cadence),
    nutritionTrendFor(userId, dateKey, startDateKey),
    weightHistory(userId, dateKey, startDateKey),
    recentNotes(userId, dateKey, startDateKey),
  ]);

  return json({ points, summary, nutritionTrend, weightSeries, dailyNotes });
});
