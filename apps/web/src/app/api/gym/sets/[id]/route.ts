import { updateWorkoutSetSchema } from '@progress-graph/core';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { workoutSets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { setRecord } from '@/lib/gym';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, updateWorkoutSetSchema);
  const [set] = await getDb().update(workoutSets).set(input)
    .where(and(eq(workoutSets.userId, userId), eq(workoutSets.id, id))).returning();
  if (!set) throw new HttpError(404, 'Set not found');
  return json({ set: setRecord(set) });
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [set] = await getDb().delete(workoutSets)
    .where(and(eq(workoutSets.userId, userId), eq(workoutSets.id, id))).returning({ id: workoutSets.id });
  if (!set) throw new HttpError(404, 'Set not found');
  return json({ ok: true });
});
