import { and, eq } from 'drizzle-orm';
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
  const db = getDb();
  const foodExists = !input.foodItemId || await findFood(userId, input.foodItemId);
  if (foodExists) {
    const insert = db.insert(calorieLogs).values({ ...input, userId });
    const [row] = await (input.id ? insert.onConflictDoNothing({ target: calorieLogs.id }) : insert).returning();
    if (row) return json({ log: calorieLogRecord(row) }, 201);
  }

  if (input.id) {
    const saved = await db.query.calorieLogs.findFirst({
      where: and(eq(calorieLogs.id, input.id), eq(calorieLogs.userId, userId)),
    });
    if (saved) return json({ log: calorieLogRecord(saved) });
  }
  if (!foodExists) throw new HttpError(404, 'Food not found');
  throw new HttpError(409, 'Conflict');
});
