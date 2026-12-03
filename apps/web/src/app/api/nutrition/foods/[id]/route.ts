import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { foodItems } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';
import { customFoodRecord } from '@/lib/nutrition';
import { foodUpdate } from '@/lib/nutrition-schemas';

export const OPTIONS = preflight;

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, foodUpdate);
  const [food] = await getDb().update(foodItems).set(input)
    .where(and(eq(foodItems.userId, userId), eq(foodItems.id, id))).returning();
  if (!food) throw new HttpError(404, 'Custom food not found');
  return json({ food: customFoodRecord(food) });
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [food] = await getDb().delete(foodItems)
    .where(and(eq(foodItems.userId, userId), eq(foodItems.id, id))).returning({ id: foodItems.id });
  if (!food) throw new HttpError(404, 'Custom food not found');
  return json({ ok: true });
});
