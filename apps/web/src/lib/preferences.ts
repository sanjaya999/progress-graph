import type { UserPreferences } from '@progress-graph/core';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { DEFAULT_USER_PREFERENCES, userPreferences } from '@/db/schema';

export function preferencesRecord(row: Pick<typeof userPreferences.$inferSelect, keyof UserPreferences>): UserPreferences {
  return {
    gymEnabled: row.gymEnabled,
    nutritionEnabled: row.nutritionEnabled,
    weightUnit: row.weightUnit,
    workoutSchedule: row.workoutSchedule ?? null,
  };
}

/** Stored preferences, or the defaults when the user has never saved any. */
export async function preferencesFor(userId: string): Promise<UserPreferences> {
  const row = await getDb().query.userPreferences.findFirst({ where: eq(userPreferences.userId, userId) });
  return row ? preferencesRecord(row) : { ...DEFAULT_USER_PREFERENCES };
}
