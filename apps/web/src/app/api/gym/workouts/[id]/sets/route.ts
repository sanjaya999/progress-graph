import { createWorkoutSetSchema } from '@progress-graph/core';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { workoutSets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { assertWorkoutOwner, buildSetRows, nextSetNumberFor, setRecord } from '@/lib/gym';
import { HttpError, json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const POST = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, createWorkoutSetSchema);
  await assertWorkoutOwner(userId, id);
  const db = getDb();
  const findSavedSet = (setId: string) => db.query.workoutSets.findFirst({
    where: and(eq(workoutSets.id, setId), eq(workoutSets.sessionId, id), eq(workoutSets.userId, userId)),
  });
  const saved = input.id && await findSavedSet(input.id);
  if (saved) return json({ set: setRecord(saved) });

  const nextSetNumber = input.setNumber ?? await nextSetNumberFor(userId, id);
  const [values] = await buildSetRows(userId, id, [input], { nextSetNumber });
  const insert = db.insert(workoutSets).values(values);
  const [set] = await (input.id ? insert.onConflictDoNothing({ target: workoutSets.id }) : insert).returning();
  if (set) return json({ set: setRecord(set) }, 201);

  const concurrent = input.id && await findSavedSet(input.id);
  if (!concurrent) throw new HttpError(409, 'Conflict');
  return json({ set: setRecord(concurrent) });
});
