import { STARTER_FOODS } from '@progress-graph/core';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { foodItems } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { customFoodRecord } from '@/lib/nutrition';
import { foodInput } from '@/lib/nutrition-schemas';

const searchInput = z.strictObject({ q: z.string().trim().max(120).default('') });

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { q } = readQuery(request, searchInput);
  const custom = await getDb().select().from(foodItems).where(eq(foodItems.userId, userId));
  const search = q.toLowerCase();
  const foods = [
    ...custom.map(customFoodRecord),
    ...STARTER_FOODS.map((food) => ({ ...food, isCustom: false, isFavorite: false })),
  ].filter(({ name, category, servingLabel }) => [name, category, servingLabel].some(
    (value) => value.toLowerCase().includes(search),
  )).sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite)
    || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return json({ foods });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, foodInput);
  const [food] = await getDb().insert(foodItems).values({ ...input, userId }).returning();
  return json({ food: customFoodRecord(food) }, 201);
});
