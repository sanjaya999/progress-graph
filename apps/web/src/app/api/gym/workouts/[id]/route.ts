import { updateWorkoutSessionSchema } from '@progress-graph/core';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { workoutSessions } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { findWorkout } from '@/lib/gym';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  return json({ workout: await findWorkout(userId, id) });
});

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, updateWorkoutSessionSchema);
  const [row] = await getDb().update(workoutSessions).set(input)
    .where(and(eq(workoutSessions.userId, userId), eq(workoutSessions.id, id))).returning({ id: workoutSessions.id });
  if (!row) throw new HttpError(404, 'Workout not found');
  return json({ workout: await findWorkout(userId, id) });
});

/** Sets are removed by the cascading session foreign key. */
export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [row] = await getDb().delete(workoutSessions)
    .where(and(eq(workoutSessions.userId, userId), eq(workoutSessions.id, id))).returning({ id: workoutSessions.id });
  if (!row) throw new HttpError(404, 'Workout not found');
  return json({ ok: true });
});
