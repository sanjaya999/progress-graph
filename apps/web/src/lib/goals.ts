import { getPeriodKeyForCadence } from '@progress-graph/core';
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { checkIns, goals } from '@/db/schema';
import { publicRecord } from './records';

export const cadences = ['daily', 'weekly', 'monthly'] as const;

export function periodCadence(periodKey: string) {
  if (periodKey.length === 10) return 'daily';
  return periodKey.includes('-W') ? 'weekly' : 'monthly';
}

export function listGoals(userId: string, includeArchived: boolean, collectionId?: string) {
  return getDb().select().from(goals)
    .where(and(
      eq(goals.userId, userId),
      includeArchived ? undefined : isNull(goals.archivedAt),
      collectionId === undefined ? undefined : eq(goals.collectionId, collectionId),
    ))
    .orderBy(
      sql`case ${goals.cadence} when 'daily' then 0 when 'weekly' then 1 else 2 end`,
      asc(goals.sortOrder), asc(goals.createdAt), asc(goals.id),
    );
}

export function currentCheckIns(
  goalRows: Array<typeof goals.$inferSelect>,
  checkInRows: Array<typeof checkIns.$inferSelect>,
  dateKey: string,
) {
  const byId = new Map(goalRows.map((goal) => [goal.id, getPeriodKeyForCadence(dateKey, goal.cadence)]));
  return checkInRows.filter((checkIn) => byId.get(checkIn.goalId) === checkIn.periodKey);
}

export function listCheckIns(userId: string, from?: string, to?: string, collectionId?: string) {
  // Periods overlap the day range when their canonical keys fall between the
  // keys containing the two dates. Stored keys retain their original cadence.
  const window = from || to
    ? or(...cadences.map((cadence) => {
        const keyLength = cadence === 'daily' ? 10 : cadence === 'weekly' ? 8 : 7;
        return and(
          sql`length(${checkIns.periodKey}) = ${keyLength}`,
          from ? gte(checkIns.periodKey, getPeriodKeyForCadence(from, cadence)) : undefined,
          to ? lte(checkIns.periodKey, getPeriodKeyForCadence(to, cadence)) : undefined,
        );
      }))
    : undefined;

  const db = getDb();
  const scopedGoals = collectionId === undefined ? undefined : db.select({ id: goals.id }).from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.collectionId, collectionId)));
  return db.select().from(checkIns)
    .where(and(eq(checkIns.userId, userId), window, scopedGoals ? inArray(checkIns.goalId, scopedGoals) : undefined))
    .orderBy(asc(checkIns.periodKey), asc(checkIns.goalId));
}

export function scoreGoal(row: typeof goals.$inferSelect) {
  return {
    ...publicRecord(row),
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

export function scoreCheckIn(row: typeof checkIns.$inferSelect) {
  return {
    ...publicRecord(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
