import { getDb } from '@/db';
import { calorieLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateQuerySchema, todayKey } from '@/lib/dates';
import { HttpError, json, preflight, readBody, readQuery } from '@/lib/http';
import { calorieLogRecord, findFood, nutritionFor } from '@/lib/nutrition';
import { calorieInput } from '@/lib/nutrition-schemas';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { dateKey = todayKey() } = readQuery(request, dateQuerySchema);
  return json(await nutritionFor(userId, dateKey));
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, calorieInput);
  if (input.foodItemId && !(await findFood(userId, input.foodItemId))) throw new HttpError(404, 'Food not found');
  const [row] = await getDb().insert(calorieLogs).values({ ...input, userId }).returning();
  return json({ log: calorieLogRecord(row) }, 201);
});
