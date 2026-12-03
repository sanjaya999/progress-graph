import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { calorieLogs, savedMeals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';
import { mealPortion } from '@/lib/meals';
import { calorieLogRecord } from '@/lib/nutrition';
import { logMealInput } from '@/lib/nutrition-schemas';

export const OPTIONS = preflight;

export const POST = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, logMealInput);
  const db = getDb();
  const meal = await db.query.savedMeals.findFirst({
    where: and(eq(savedMeals.userId, userId), eq(savedMeals.id, id)),
  });
  if (!meal) throw new HttpError(404, 'Saved meal not found');

  const rows = await db.insert(calorieLogs)
    .values(meal.itemsJson.map((item) => ({ ...mealPortion(item), ...input, userId })))
    .returning();
  return json({ logs: rows.map(calorieLogRecord) }, 201);
});
