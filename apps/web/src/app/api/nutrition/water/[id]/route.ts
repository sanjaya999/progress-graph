import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { waterLogs } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { HttpError, json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(waterLogs)
    .where(and(eq(waterLogs.userId, userId), eq(waterLogs.id, id))).returning({ id: waterLogs.id });
  if (!row) throw new HttpError(404, 'Water log not found');
  return json({ ok: true });
});
