import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { customExercises } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

/** Logged sets keep their exercise snapshot, so history survives deletion. */
export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(customExercises)
    .where(and(eq(customExercises.userId, userId), eq(customExercises.id, id))).returning({ id: customExercises.id });
  if (!row) throw new HttpError(404, 'Custom exercise not found');
  return json({ ok: true });
});
