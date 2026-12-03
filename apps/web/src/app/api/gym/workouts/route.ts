import { randomUUID } from 'node:crypto';
import { createWorkoutSessionSchema, workoutListQuerySchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { workoutSessions, workoutSets } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { buildSetRows, listWorkouts, lookupWorkout, workoutRecord, workoutSetsFor } from '@/lib/gym';
import type { WorkoutRecord } from '@/lib/gym';
import { databaseCode, HttpError, json, preflight, readBody, readQuery } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { limit, dateKey } = readQuery(request, workoutListQuerySchema);
  return json({ workouts: await listWorkouts(userId, { limit, dateKey }) });
});

export const POST = authenticated(async (request, userId) => {
  const { id: clientId, sets, ...input } = await readBody(request, createWorkoutSessionSchema);
  const id = clientId ?? randomUUID();
  const db = getDb();
  const insertSession = db.insert(workoutSessions).values({ ...input, id, userId });

  async function replay(workout: WorkoutRecord) {
    const savedIds = new Set(workout.sets.map((set) => set.id));
    const missingIds = new Set(sets.flatMap((set) => set.id && !savedIds.has(set.id) ? [set.id] : []));
    if (missingIds.size === 0) return json({ workout });

    const rows = await buildSetRows(userId, id, sets, { pathPrefix: 'sets', onlyIds: missingIds });
    await db.insert(workoutSets).values(rows).onConflictDoNothing({ target: workoutSets.id });
    const updated = await lookupWorkout(userId, id);
    const updatedIds = new Set(updated?.sets.map((set) => set.id));
    if (!updated || [...missingIds].some((setId) => !updatedIds.has(setId))) throw new HttpError(409, 'Conflict');
    return json({ workout: updated });
  }

  if (sets.length === 0) {
    const [session] = await (clientId ? insertSession.onConflictDoNothing({ target: workoutSessions.id }) : insertSession)
      .returning();
    if (session) return json({ workout: workoutRecord(session, []) }, 201);
    const saved = await lookupWorkout(userId, id);
    if (!saved) throw new HttpError(409, 'Conflict');
    return json({ workout: saved });
  }

  const saved = clientId && await lookupWorkout(userId, id);
  if (saved) return replay(saved);

  const setRows = await buildSetRows(userId, id, sets, { pathPrefix: 'sets' });
  try {
    // A duplicate session aborts the batch before it can create any ID-less sets.
    const [[session], insertedSets] = await db.batch([
      insertSession.returning(),
      db.insert(workoutSets).values(setRows).returning(),
    ]);
    const ordered = clientId
      ? await workoutSetsFor(userId, id)
      : insertedSets.sort((a, b) => a.setNumber - b.setNumber);
    return json({ workout: workoutRecord(session, ordered) }, 201);
  } catch (error) {
    if (databaseCode(error) !== '23505') throw error;
    const concurrent = clientId && await lookupWorkout(userId, id);
    if (!concurrent) throw new HttpError(409, 'Conflict');
    return replay(concurrent);
  }
});
