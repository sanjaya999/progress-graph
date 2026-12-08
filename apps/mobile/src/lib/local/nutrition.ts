/** Nutrition and body weight, as progress-graph-web's `/api/nutrition/*` and `/api/body/*` answer them. */
import { addDays, computeDailyNutritionSummary, computeWeightSeries, STARTER_FOODS } from '@progress-graph/core';
import type { FoodItem } from '@progress-graph/core';

import { generateUuid } from '../uuid';
import type { Db } from './db';
import { fail, now, readBody, readInput, readQuery, todayKey } from './http';
import type { Handler } from './http';
import { deterministicUuid } from './ids';
import {
  calorieInput,
  copyYesterdayInput,
  dateQuerySchema,
  foodInput,
  foodSearchInput,
  foodUpdate,
  logMealInput,
  mealInput,
  portionInput,
  targetInput,
  waterInput,
  weightInput,
  weightRangeInput,
} from './inputs';
import type { Route } from './router';
import { byId, first, insert, list, placeholders, removeById, replaceSingle, update, upsert } from './store';
import { calorieLogs, foods, meals, targets, waterLogs, weightLogs } from './tables';
import type { CalorieLogRecord, FoodRecord, MealRecord, TargetRecord, WeightLogRecord } from './tables';
import type { MealSnapshot } from '../api';

const DEFAULT_NUTRITION_TARGET = { calories: 2200, protein: 160, carbs: 220, fat: 70, waterMl: 3000 } as const;

const starterFoodById = new Map(STARTER_FOODS.map((food) => [food.id, food]));

export async function targetFor(db: Db): Promise<TargetRecord> {
  return (await first(db, targets)) ?? { ...DEFAULT_NUTRITION_TARGET, updatedAt: null };
}

export async function nutritionFor(db: Db, dateKey: string) {
  const [target, logs, water, weightLog] = await Promise.all([
    targetFor(db),
    list(db, calorieLogs, 'WHERE dateKey = ? ORDER BY createdAt, id', dateKey),
    waterFor(db, dateKey),
    first(db, weightLogs, 'WHERE dateKey = ?', dateKey),
  ]);
  return { target, logs, waterLogs: water, summary: computeDailyNutritionSummary(target, logs, water), weightLog };
}

function waterFor(db: Db, dateKey: string) {
  return list(db, waterLogs, 'WHERE dateKey = ? ORDER BY createdAt, id', dateKey);
}

/** Daily calorie and protein totals up to `dateKey`, every day from `startDateKey` when given. */
export async function nutritionTrendFor(db: Db, dateKey: string, startDateKey?: string) {
  const [target, totals] = await Promise.all([
    targetFor(db),
    db.getAllAsync<{ dateKey: string; calories: number; protein: number }>(
      `SELECT dateKey, sum(calories) AS calories, sum(protein) AS protein FROM ${calorieLogs.name}
       WHERE dateKey <= ? ${startDateKey ? 'AND dateKey >= ?' : ''} GROUP BY dateKey ORDER BY dateKey`,
      startDateKey ? [dateKey, startDateKey] : [dateKey],
    ),
  ]);
  const targetsOf = { calorieTarget: target.calories, proteinTarget: target.protein };
  if (!startDateKey) return totals.map((row) => ({ ...row, ...targetsOf }));

  const byDate = new Map(totals.map((row) => [row.dateKey, row]));
  const trend = [];
  for (let day = startDateKey; ; day = addDays(day, 1)) {
    trend.push({ ...(byDate.get(day) ?? { dateKey: day, calories: 0, protein: 0 }), ...targetsOf });
    if (day === dateKey) break;
  }
  return trend;
}

function inclusiveDayCount(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}

export async function weightHistory(db: Db, endDateKey: string, startDateKey?: string) {
  const firstDateKey = startDateKey && (startDateKey < '0000-01-07' ? '0000-01-01' : addDays(startDateKey, -6));
  const all = await list(
    db, weightLogs,
    `WHERE dateKey <= ? ${firstDateKey ? 'AND dateKey >= ?' : ''} ORDER BY dateKey`,
    ...(firstDateKey ? [endDateKey, firstDateKey] : [endDateKey]),
  );
  const days = all.length ? inclusiveDayCount(all[0].dateKey, all[all.length - 1].dateKey) : 0;
  const inRange = ({ dateKey }: { dateKey: string }) => !startDateKey || dateKey >= startDateKey;
  return { weightLogs: all.filter(inRange), series: computeWeightSeries(all, days).filter(inRange) };
}

export async function latestWeightFor(db: Db, dateKey: string) {
  // The latest seven readings hold every reading in the latest one's seven-day window.
  const rows = await list(db, weightLogs, 'WHERE dateKey <= ? ORDER BY dateKey DESC LIMIT 7', dateKey);
  return computeWeightSeries(rows, 1).at(-1) ?? null;
}

async function findFood(db: Db, foodId: string): Promise<FoodItem | null> {
  return starterFoodById.get(foodId) ?? byId(db, foods, foodId);
}

const customFood = (food: FoodRecord) => ({ ...food, isCustom: true });

function mealPortion(item: MealSnapshot) {
  return {
    name: item.name,
    foodItemId: item.foodItemId,
    servingLabel: item.servingLabel,
    calories: item.calories * item.quantity,
    protein: item.protein * item.quantity,
    carbs: item.carbs * item.quantity,
    fat: item.fat * item.quantity,
  };
}

/** Each meal item as a per-serving snapshot, so the meal survives later food edits. */
async function snapshotMeal(db: Db, items: ReturnType<typeof mealInput.parse>['items']): Promise<MealSnapshot[]> {
  const customIds = [...new Set(items.flatMap((item) => (
    'foodItemId' in item && !starterFoodById.has(item.foodItemId) ? [item.foodItemId] : []
  )))];
  const custom = customIds.length
    ? await list(db, foods, `WHERE id IN ${placeholders(customIds.length)}`, ...customIds)
    : [];
  const customById = new Map(custom.map((food) => [food.id, food]));

  return items.map((item) => {
    let snapshot: MealSnapshot;
    if ('foodItemId' in item) {
      const food = starterFoodById.get(item.foodItemId) ?? customById.get(item.foodItemId);
      if (!food) fail(404, 'Food not found');
      const { id, name, servingLabel, calories, protein, carbs, fat } = food;
      snapshot = { foodItemId: id, name, servingLabel, calories, protein, carbs, fat, quantity: item.quantity };
    } else {
      snapshot = item;
    }
    readInput(portionInput, mealPortion(snapshot));
    return snapshot;
  });
}

const getDay: Handler = async (context) => {
  const { dateKey = todayKey() } = readQuery(dateQuerySchema, context);
  return nutritionFor(context.db, dateKey);
};

const addLog: Handler = async (context) => {
  const { db } = context;
  const { id, ...input } = readBody(calorieInput, context);
  const foodExists = !input.foodItemId || (await findFood(db, input.foodItemId)) !== null;
  if (foodExists) {
    const log: CalorieLogRecord = { id: id ?? generateUuid(), ...input, createdAt: now() };
    if (await insert(db, calorieLogs, log, id ? 'IGNORE' : undefined)) return { log };
  }
  if (id) {
    const saved = await byId(db, calorieLogs, id);
    if (saved) return { log: saved };
  }
  if (!foodExists) fail(404, 'Food not found');
  return fail(409, 'Conflict');
};

const removeLog: Handler = async ({ db, params }) => {
  if (!(await removeById(db, calorieLogs, params.id))) fail(404, 'Calorie log not found');
  return { ok: true };
};

const copyYesterday: Handler = async (context) => {
  const { db } = context;
  const { dateKey } = readBody(copyYesterdayInput, context);
  const yesterday = await list(db, calorieLogs, 'WHERE dateKey = ?', addDays(dateKey, -1));
  const createdAt = now();
  const copied: CalorieLogRecord[] = [];
  for (const source of yesterday) {
    // One id per source log and day, so a retry copies nothing twice but a newer source log still copies.
    const copy = { ...source, id: deterministicUuid(`copy-yesterday:${source.id}:${dateKey}`), dateKey, createdAt };
    if (await insert(db, calorieLogs, copy, 'IGNORE')) copied.push(copy);
  }
  return { logs: copied, copiedCount: copied.length };
};

const getTarget: Handler = async ({ db }) => ({ target: await targetFor(db) });

const saveTarget: Handler = async (context) => {
  const target: TargetRecord = { ...readBody(targetInput, context), updatedAt: now() };
  await replaceSingle(context.db, targets, target);
  return { target };
};

const listFoods: Handler = async (context) => {
  const { q } = readQuery(foodSearchInput, context);
  const search = q.toLowerCase();
  const all = [
    ...(await list(context.db, foods)).map(customFood),
    ...STARTER_FOODS.map((food) => ({ ...food, isCustom: false, isFavorite: false })),
  ];
  return {
    foods: all
      .filter(({ name, category, servingLabel }) => [name, category, servingLabel].some(
        (value) => value.toLowerCase().includes(search),
      ))
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  };
};

const createFood: Handler = async (context) => {
  const { isFavorite = false, ...input } = readBody(foodInput, context);
  const food: FoodRecord = { id: generateUuid(), ...input, isFavorite, createdAt: now() };
  await insert(context.db, foods, food);
  return { food: customFood(food) };
};

const updateFood: Handler = async (context) => {
  const food = await update(context.db, foods, context.params.id, readBody(foodUpdate, context));
  if (!food) fail(404, 'Custom food not found');
  return { food: customFood(food) };
};

const removeFood: Handler = async ({ db, params }) => {
  if (!(await removeById(db, foods, params.id))) fail(404, 'Custom food not found');
  return { ok: true };
};

const listMeals: Handler = async ({ db }) => ({ meals: await list(db, meals, 'ORDER BY createdAt, id') });

const createMeal: Handler = async (context) => {
  const input = readBody(mealInput, context);
  const meal: MealRecord = {
    id: generateUuid(),
    name: input.name,
    items: await snapshotMeal(context.db, input.items),
    createdAt: now(),
  };
  await insert(context.db, meals, meal);
  return { meal };
};

const removeMeal: Handler = async ({ db, params }) => {
  if (!(await removeById(db, meals, params.id))) fail(404, 'Saved meal not found');
  return { ok: true };
};

const logMeal: Handler = async (context) => {
  const { db } = context;
  const input = readBody(logMealInput, context);
  const meal = await byId(db, meals, context.params.id);
  if (!meal) fail(404, 'Saved meal not found');
  const createdAt = now();
  const logs = meal.items.map((item): CalorieLogRecord => ({ id: generateUuid(), ...mealPortion(item), ...input, createdAt }));
  for (const log of logs) await insert(db, calorieLogs, log);
  return { logs };
};

const getWater: Handler = async (context) => {
  const { dateKey = todayKey() } = readQuery(dateQuerySchema, context);
  return { waterLogs: await waterFor(context.db, dateKey) };
};

const addWater: Handler = async (context) => {
  const { db } = context;
  const { id, ...input } = readBody(waterInput, context);
  const waterLog = { id: id ?? generateUuid(), ...input, createdAt: now() };
  if (await insert(db, waterLogs, waterLog, id ? 'IGNORE' : undefined)) return { waterLog };
  const saved = await byId(db, waterLogs, waterLog.id);
  if (!saved) fail(409, 'Conflict');
  return { waterLog: saved };
};

const removeWater: Handler = async ({ db, params }) => {
  if (!(await removeById(db, waterLogs, params.id))) fail(404, 'Water log not found');
  return { ok: true };
};

const getWeight: Handler = async (context) => {
  const { db } = context;
  const { range } = readQuery(weightRangeInput, context);
  const latest = await first(db, weightLogs, 'ORDER BY dateKey DESC');
  if (!latest) return { weightLogs: [], series: [] };

  // Anchored on the latest reading, like the core series, even when it is ahead of today's UTC date.
  const { dateKey } = latest;
  const rangeDays = Math.min(range === '30d' ? 30 : 90, inclusiveDayCount('0000-01-01', dateKey));
  return weightHistory(db, dateKey, range === 'all' ? undefined : addDays(dateKey, 1 - rangeDays));
};

const saveWeight: Handler = async (context) => {
  const { db } = context;
  const input = readBody(weightInput, context);
  const reading: WeightLogRecord = { id: generateUuid(), ...input, createdAt: now() };
  await upsert(db, weightLogs, reading, ['dateKey'], ['weightKg']);
  return { weightLog: await first(db, weightLogs, 'WHERE dateKey = ?', input.dateKey) };
};

const removeWeight: Handler = async ({ db, params }) => {
  if (!(await removeById(db, weightLogs, params.id))) fail(404, 'Weight log not found');
  return { ok: true };
};

export const nutritionRoutes: Route<Handler>[] = [
  { method: 'GET', pattern: '/api/nutrition/logs', handler: getDay },
  { method: 'POST', pattern: '/api/nutrition/logs', handler: addLog },
  { method: 'DELETE', pattern: '/api/nutrition/logs/:id', handler: removeLog },
  { method: 'POST', pattern: '/api/nutrition/logs/copy-yesterday', handler: copyYesterday },
  { method: 'GET', pattern: '/api/nutrition/targets', handler: getTarget },
  { method: 'PUT', pattern: '/api/nutrition/targets', handler: saveTarget },
  { method: 'GET', pattern: '/api/nutrition/foods', handler: listFoods },
  { method: 'POST', pattern: '/api/nutrition/foods', handler: createFood },
  { method: 'PATCH', pattern: '/api/nutrition/foods/:id', handler: updateFood },
  { method: 'DELETE', pattern: '/api/nutrition/foods/:id', handler: removeFood },
  { method: 'GET', pattern: '/api/nutrition/meals', handler: listMeals },
  { method: 'POST', pattern: '/api/nutrition/meals', handler: createMeal },
  { method: 'DELETE', pattern: '/api/nutrition/meals/:id', handler: removeMeal },
  { method: 'POST', pattern: '/api/nutrition/meals/:id/log', handler: logMeal },
  { method: 'GET', pattern: '/api/nutrition/water', handler: getWater },
  { method: 'POST', pattern: '/api/nutrition/water', handler: addWater },
  { method: 'DELETE', pattern: '/api/nutrition/water/:id', handler: removeWater },
  { method: 'GET', pattern: '/api/body/weight', handler: getWeight },
  { method: 'POST', pattern: '/api/body/weight', handler: saveWeight },
  { method: 'DELETE', pattern: '/api/body/weight/:id', handler: removeWeight },
];
