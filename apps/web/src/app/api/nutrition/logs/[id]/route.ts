import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { calorieLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(calorieLogs)
    .where(and(eq(calorieLogs.id, id), eq(calorieLogs.userId, userId))).returning({ id: calorieLogs.id });
  if (!row) throw new HttpError(404, 'Calorie log not found');
  return json({ ok: true });
});
