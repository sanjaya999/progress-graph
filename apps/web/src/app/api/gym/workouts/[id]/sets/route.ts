import { createWorkoutSetSchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { workoutSets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { assertWorkoutOwner, buildSetRows, nextSetNumberFor, setRecord } from '@/lib/gym';
import { json, preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const POST = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const input = await readBody(request, createWorkoutSetSchema);
  await assertWorkoutOwner(userId, id);
  const nextSetNumber = input.setNumber ?? await nextSetNumberFor(userId, id);
  const [values] = await buildSetRows(userId, id, [input], { nextSetNumber });
  const [set] = await getDb().insert(workoutSets).values(values).returning();
  return json({ set: setRecord(set) }, 201);
});
