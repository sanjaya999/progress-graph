import { randomUUID } from 'node:crypto';
import { createWorkoutSessionSchema, workoutListQuerySchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { workoutSessions, workoutSets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { buildSetRows, listWorkouts, workoutRecord } from '@/lib/gym';
import { json, preflight, readBody, readQuery } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { limit, dateKey } = readQuery(request, workoutListQuerySchema);
  return json({ workouts: await listWorkouts(userId, { limit, dateKey }) });
});

export const POST = authenticated(async (request, userId) => {
  const { sets, ...input } = await readBody(request, createWorkoutSessionSchema);
  const id = randomUUID();
  const setRows = await buildSetRows(userId, id, sets, { pathPrefix: 'sets' });
  const db = getDb();
  const insertSession = db.insert(workoutSessions).values({ ...input, id, userId }).returning();

  if (setRows.length === 0) {
    const [session] = await insertSession;
    return json({ workout: workoutRecord(session, []) }, 201);
  }
  // A neon-http batch runs in one transaction, so a session never exists without its sets.
  const [[session], insertedSets] = await db.batch([
    insertSession,
    db.insert(workoutSets).values(setRows).returning(),
  ]);
  const ordered = [...insertedSets].sort((a, b) => a.setNumber - b.setNumber);
  return json({ workout: workoutRecord(session, ordered) }, 201);
});
