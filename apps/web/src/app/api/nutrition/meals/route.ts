import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { savedMeals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { json, preflight, readBody } from '@/lib/http';
import { mealRecord, snapshotMeal } from '@/lib/meals';
import { mealInput } from '@/lib/nutrition-schemas';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => {
  const rows = await getDb().select().from(savedMeals)
    .where(eq(savedMeals.userId, userId)).orderBy(asc(savedMeals.createdAt), asc(savedMeals.id));
  return json({ meals: rows.map(mealRecord) });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, mealInput);
  const itemsJson = await snapshotMeal(userId, input.items);
  const [row] = await getDb().insert(savedMeals).values({ userId, name: input.name, itemsJson }).returning();
  return json({ meal: mealRecord(row) }, 201);
});
