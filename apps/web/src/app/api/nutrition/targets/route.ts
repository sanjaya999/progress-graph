import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { nutritionTargets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { json, preflight, readBody } from '@/lib/http';
import { targetFor } from '@/lib/nutrition';
import { targetInput } from '@/lib/nutrition-schemas';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => json({ target: await targetFor(userId) }));

export const PUT = authenticated(async (request, userId) => {
  const input = await readBody(request, targetInput);
  const [target] = await getDb().insert(nutritionTargets).values({ ...input, userId })
    .onConflictDoUpdate({ target: nutritionTargets.userId, set: { ...input, updatedAt: sql`now()` } })
    .returning();
  return json({ target: publicRecord(target) });
});
