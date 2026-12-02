import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { savedMeals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(savedMeals)
    .where(and(eq(savedMeals.userId, userId), eq(savedMeals.id, id))).returning({ id: savedMeals.id });
  if (!row) throw new HttpError(404, 'Saved meal not found');
  return json({ ok: true });
});
