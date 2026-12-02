import { computeDailyNutritionSummary, STARTER_FOODS } from '@progress-graph/core';
import type { FoodItem } from '@progress-graph/core';
import { and, asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { calorieLogs, DEFAULT_NUTRITION_TARGET, foodItems, nutritionTargets, waterLogs, weightLogs } from '@/db/schema';
import { publicRecord } from './records';

export function targetFor(userId: string) {
  return getDb().query.nutritionTargets.findFirst({
    where: eq(nutritionTargets.userId, userId),
  }).then((row) => row ? publicRecord(row) : { ...DEFAULT_NUTRITION_TARGET, updatedAt: null });
}

export function calorieLogRecord(row: typeof calorieLogs.$inferSelect) {
  return { ...publicRecord(row), foodItemId: row.foodItemId ?? undefined, servingLabel: row.servingLabel ?? undefined };
}

export function waterFor(userId: string, dateKey: string) {
  return getDb().select().from(waterLogs)
    .where(and(eq(waterLogs.userId, userId), eq(waterLogs.dateKey, dateKey)))
    .orderBy(asc(waterLogs.createdAt), asc(waterLogs.id));
}

export async function nutritionFor(userId: string, dateKey: string) {
  const db = getDb();
  const [target, entries, water, weightLog] = await Promise.all([
    targetFor(userId),
    db.select().from(calorieLogs)
      .where(and(eq(calorieLogs.userId, userId), eq(calorieLogs.dateKey, dateKey)))
      .orderBy(asc(calorieLogs.createdAt), asc(calorieLogs.id)),
    waterFor(userId, dateKey),
    db.query.weightLogs.findFirst({
      where: and(eq(weightLogs.userId, userId), eq(weightLogs.dateKey, dateKey)),
    }),
  ]);
  const logs = entries.map(calorieLogRecord);
  return {
    target,
    logs,
    waterLogs: water.map(publicRecord),
    summary: computeDailyNutritionSummary(target, logs, water),
    weightLog: weightLog ? publicRecord(weightLog) : null,
  };
}

export const starterFoodById = new Map(STARTER_FOODS.map((food) => [food.id, food]));

export function customFoodRecord(row: typeof foodItems.$inferSelect) {
  return { ...publicRecord(row), isCustom: true };
}

export async function findFood(userId: string, foodId: string): Promise<FoodItem | undefined> {
  return starterFoodById.get(foodId) ?? getDb().query.foodItems.findFirst({
    where: and(eq(foodItems.userId, userId), eq(foodItems.id, foodId)),
  });
}
