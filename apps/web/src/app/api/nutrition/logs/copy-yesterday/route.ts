import { addDays } from '@progress-graph/core';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { calorieLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateKeySchema } from '@/lib/dates';
import { json, preflight, readBody } from '@/lib/http';
import { calorieLogRecord } from '@/lib/nutrition';

const copyInput = z.strictObject({ dateKey: dateKeySchema.refine((value) => value >= '0000-01-02', 'Date has no representable previous day') });

export const OPTIONS = preflight;

export const POST = authenticated(async (request, userId) => {
  const { dateKey } = await readBody(request, copyInput);
  const yesterday = addDays(dateKey, -1);
  const db = getDb();

  // A deterministic UUID for each source log and destination prevents
  // duplicate rows on a retry while permitting new source rows to be copied.
  const digest = sql`md5('copy-yesterday:' || ${calorieLogs.id} || ':' || ${dateKey}::text)`;
  const rows = await db.insert(calorieLogs).select(db.select({
    id: sql<string>`overlay(overlay(${digest} placing '3' from 13) placing '8' from 17)::uuid::text`.as('id'),
    userId: calorieLogs.userId,
    dateKey: sql<string>`${dateKey}::text`.as('date_key'),
    mealType: calorieLogs.mealType,
    name: calorieLogs.name,
    foodItemId: calorieLogs.foodItemId,
    servingLabel: calorieLogs.servingLabel,
    calories: calorieLogs.calories,
    protein: calorieLogs.protein,
    carbs: calorieLogs.carbs,
    fat: calorieLogs.fat,
    createdAt: sql<Date>`now()`.as('created_at'),
  }).from(calorieLogs).where(and(eq(calorieLogs.userId, userId), eq(calorieLogs.dateKey, yesterday))))
    .onConflictDoNothing({ target: calorieLogs.id }).returning();

  return json({ logs: rows.map(calorieLogRecord), copiedCount: rows.length }, rows.length ? 201 : 200);
});
