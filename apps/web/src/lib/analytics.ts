import {
  addDays, computeMomentumAndScores, getPeriodEndDateKey, getPeriodKeyForCadence, getPeriodStartDateKey,
} from '@progress-graph/core';
import type { AnalyticsRange, Cadence } from '@progress-graph/core';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { calorieLogs, dailyNotes } from '@/db/schema';
import { listCheckIns, listGoals, scoreCheckIn, scoreGoal } from './goals';
import { HttpError } from './http';
import { targetFor } from './nutrition';
import { publicRecord } from './records';

const rangeDays = { '7d': 7, '30d': 30, '90d': 90 } as const;

export function historyStart(endDateKey: string, range: AnalyticsRange) {
  try {
    getPeriodEndDateKey(endDateKey, 'weekly');
    const start = range === 'all' ? undefined : addDays(endDateKey, 1 - rangeDays[range]);
    getPeriodStartDateKey(getPeriodKeyForCadence(start ?? endDateKey, 'weekly'), 'weekly');
    return start;
  } catch (error) {
    if (error instanceof RangeError) throw new HttpError(400, 'dateKey is outside the supported history window');
    throw error;
  }
}

export async function momentumFor(
  userId: string, dateKey: string, range: AnalyticsRange, cadenceFilter: 'all' | Cadence = 'all',
) {
  const [goals, checkIns] = await Promise.all([
    listGoals(userId, true),
    listCheckIns(userId, undefined, dateKey),
  ]);
  // Keep earlier check-ins so the scorer can determine when tracking started.
  const momentum = computeMomentumAndScores({
    goals: goals.map(scoreGoal),
    checkIns: checkIns.map(scoreCheckIn),
    endDateKey: dateKey,
    range,
    cadenceFilter,
  });
  return { ...momentum, goals, checkIns };
}

export async function nutritionTrendFor(userId: string, dateKey: string, startDateKey?: string) {
  const [target, totals] = await Promise.all([
    targetFor(userId),
    getDb().select({
      dateKey: calorieLogs.dateKey,
      calories: sql<number>`sum(${calorieLogs.calories}::double precision)`.mapWith(Number),
      protein: sql<number>`sum(${calorieLogs.protein}::double precision)`.mapWith(Number),
    }).from(calorieLogs).where(and(
      eq(calorieLogs.userId, userId), lte(calorieLogs.dateKey, dateKey),
      startDateKey ? gte(calorieLogs.dateKey, startDateKey) : undefined,
    )).groupBy(calorieLogs.dateKey).orderBy(asc(calorieLogs.dateKey)),
  ]);
  const targets = { calorieTarget: target.calories, proteinTarget: target.protein };

  if (!startDateKey) return totals.map((row) => ({ ...row, ...targets }));

  const byDate = new Map(totals.map((row) => [row.dateKey, row]));
  const trend = [];
  for (let day = startDateKey; ; day = addDays(day, 1)) {
    const point = byDate.get(day) ?? { dateKey: day, calories: 0, protein: 0 };
    trend.push({ ...point, ...targets });
    if (day === dateKey) break;
  }
  return trend;
}

export async function recentNotes(userId: string, dateKey: string, startDateKey?: string) {
  const rows = await getDb().select().from(dailyNotes).where(and(
    eq(dailyNotes.userId, userId), lte(dailyNotes.dateKey, dateKey),
    startDateKey ? gte(dailyNotes.dateKey, startDateKey) : undefined,
  )).orderBy(desc(dailyNotes.dateKey)).limit(14);
  return rows.map(publicRecord);
}
