import { updateGoalSchema } from '@progress-graph/core';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { goals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { withOwnedCollection } from '@/lib/collections';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const { archivedAt, ...input } = await readBody(request, updateGoalSchema);
  const [goal] = await withOwnedCollection(userId, input.collectionId, () => getDb().update(goals)
    .set({ ...input, archivedAt: typeof archivedAt === 'string' ? new Date(archivedAt) : archivedAt })
    .where(and(eq(goals.id, id), eq(goals.userId, userId))).returning());
  if (!goal) throw new HttpError(404, 'Goal not found');
  return json({ goal: publicRecord(goal) });
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [goal] = await getDb().delete(goals)
    .where(and(eq(goals.id, id), eq(goals.userId, userId))).returning({ id: goals.id });
  if (!goal) throw new HttpError(404, 'Goal not found');
  return json({ ok: true });
});
