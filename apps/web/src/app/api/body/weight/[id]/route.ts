import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { weightLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(weightLogs)
    .where(and(eq(weightLogs.userId, userId), eq(weightLogs.id, id))).returning({ id: weightLogs.id });
  if (!row) throw new HttpError(404, 'Weight log not found');
  return json({ ok: true });
});
