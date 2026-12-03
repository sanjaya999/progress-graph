import { randomUUID } from 'node:crypto';
import { findStarterExercise, summarizeWorkoutSets } from '@progress-graph/core';
import type {
  createWorkoutSetSchema, EquipmentType, MuscleGroup, WorkoutSet,
} from '@progress-graph/core';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb } from '@/db';
import { customExercises, workoutSessions, workoutSets } from '@/db/schema';
import { HttpError } from './http';
import { publicRecord } from './records';

type SetInput = z.output<typeof createWorkoutSetSchema>;
type SessionRow = typeof workoutSessions.$inferSelect;
type SetRow = typeof workoutSets.$inferSelect;

interface ExerciseSnapshot {
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
}

export function customExerciseRecord(row: typeof customExercises.$inferSelect) {
  return { ...publicRecord(row), createdAt: row.createdAt.toISOString(), isCustom: true as const };
}

export function setRecord(row: SetRow): WorkoutSet & { id: string; sessionId: string; createdAt: string } {
  return { ...publicRecord(row), createdAt: row.createdAt.toISOString() };
}

function sessionRecord(row: SessionRow) {
  return { ...publicRecord(row), createdAt: row.createdAt.toISOString() };
}

export function workoutRecord(row: SessionRow, sets: SetRow[]) {
  const records = sets.map(setRecord);
  return { ...sessionRecord(row), sets: records, ...summarizeWorkoutSets(records) };
}

export type WorkoutRecord = ReturnType<typeof workoutRecord>;

const setOrder = [asc(workoutSets.setNumber), asc(workoutSets.createdAt), asc(workoutSets.id)];

function groupSets(sessions: SessionRow[], sets: SetRow[]): WorkoutRecord[] {
  const bySession = new Map<string, SetRow[]>();
  for (const set of sets) {
    const bucket = bySession.get(set.sessionId);
    if (bucket) bucket.push(set);
    else bySession.set(set.sessionId, [set]);
  }
  return sessions.map((session) => workoutRecord(session, bySession.get(session.id) ?? []));
}

/** Newest-first workouts with their ordered sets, scoped to the user. */
export async function listWorkouts(
  userId: string,
  options: { limit?: number; dateKey?: string; sinceDateKey?: string } = {},
): Promise<WorkoutRecord[]> {
  const db = getDb();
  const filters = [eq(workoutSessions.userId, userId)];
  if (options.dateKey) filters.push(eq(workoutSessions.dateKey, options.dateKey));
  if (options.sinceDateKey) filters.push(gte(workoutSessions.dateKey, options.sinceDateKey));
  const query = db.select().from(workoutSessions).where(and(...filters))
    .orderBy(desc(workoutSessions.dateKey), desc(workoutSessions.createdAt), desc(workoutSessions.id));
  const sessions = await (options.limit === undefined ? query : query.limit(options.limit));
  if (sessions.length === 0) return [];

  const sets = await db.select().from(workoutSets).where(and(
    eq(workoutSets.userId, userId),
    inArray(workoutSets.sessionId, sessions.map((session) => session.id)),
  )).orderBy(...setOrder);
  return groupSets(sessions, sets);
}

export function workoutSetsFor(userId: string, id: string) {
  return getDb().select().from(workoutSets)
    .where(and(eq(workoutSets.userId, userId), eq(workoutSets.sessionId, id))).orderBy(...setOrder);
}

export async function lookupWorkout(userId: string, id: string): Promise<WorkoutRecord | undefined> {
  const db = getDb();
  const [session, sets] = await Promise.all([
    db.query.workoutSessions.findFirst({
      where: and(eq(workoutSessions.userId, userId), eq(workoutSessions.id, id)),
    }),
    workoutSetsFor(userId, id),
  ]);
  return session && workoutRecord(session, sets);
}

export async function findWorkout(userId: string, id: string): Promise<WorkoutRecord> {
  const workout = await lookupWorkout(userId, id);
  if (!workout) throw new HttpError(404, 'Workout not found');
  return workout;
}

/** Throw a 404 unless the session exists and belongs to the user. */
export async function assertWorkoutOwner(userId: string, sessionId: string) {
  const session = await getDb().query.workoutSessions.findFirst({
    columns: { id: true },
    where: and(eq(workoutSessions.userId, userId), eq(workoutSessions.id, sessionId)),
  });
  if (!session) throw new HttpError(404, 'Workout not found');
}

/**
 * Resolve snapshot metadata for each set from the input overrides, the starter
 * catalog, or the user's custom exercises (in that order).
 */
async function resolveSnapshots(userId: string, inputs: SetInput[]): Promise<Map<string, ExerciseSnapshot>> {
  const snapshots = new Map<string, ExerciseSnapshot>();
  const unknownIds = new Set<string>();
  for (const { exerciseId } of inputs) {
    const starter = findStarterExercise(exerciseId);
    if (starter) {
      snapshots.set(exerciseId, { exerciseName: starter.name, muscleGroup: starter.muscleGroup, equipment: starter.equipment });
    } else {
      unknownIds.add(exerciseId);
    }
  }
  if (unknownIds.size > 0) {
    const rows = await getDb().select().from(customExercises)
      .where(and(eq(customExercises.userId, userId), inArray(customExercises.id, [...unknownIds])));
    for (const row of rows) {
      snapshots.set(row.id, { exerciseName: row.name, muscleGroup: row.muscleGroup, equipment: row.equipment });
    }
  }
  return snapshots;
}

/**
 * Build insertable set rows. `nextSetNumber` seeds automatic numbering for sets
 * without an explicit `setNumber`; `pathPrefix` locates errors in the request body.
 * `onlyIds` limits which rows are built after numbering the full request.
 */
export async function buildSetRows(
  userId: string,
  sessionId: string,
  inputs: SetInput[],
  { nextSetNumber = 1, pathPrefix, onlyIds }: {
    nextSetNumber?: number;
    pathPrefix?: string;
    onlyIds?: ReadonlySet<string>;
  } = {},
): Promise<Array<typeof workoutSets.$inferInsert>> {
  let next = nextSetNumber;
  const numbered = inputs.map((input, index) => {
    const setNumber = input.setNumber ?? next;
    next = Math.max(next, setNumber) + 1;
    return { input, index, setNumber };
  });
  const candidates = onlyIds
    ? numbered.filter(({ input }) => input.id !== undefined && onlyIds.has(input.id))
    : numbered;
  const snapshots = await resolveSnapshots(userId, candidates.map(({ input }) => input));
  return candidates.map(({ input, index, setNumber }) => {
    const known = snapshots.get(input.exerciseId);
    const exerciseName = input.exerciseName ?? known?.exerciseName;
    const muscleGroup = input.muscleGroup ?? known?.muscleGroup;
    const equipment = input.equipment ?? known?.equipment;
    if (!exerciseName || !muscleGroup || !equipment) {
      throw new HttpError(400, 'Invalid input', [{
        path: pathPrefix === undefined ? 'exerciseId' : `${pathPrefix}.${index}.exerciseId`,
        message: 'Unknown exercise. Use a catalog or custom exercise ID, or provide exerciseName, muscleGroup, and equipment.',
      }]);
    }
    return {
      id: input.id ?? randomUUID(),
      userId,
      sessionId,
      exerciseId: input.exerciseId,
      exerciseName,
      muscleGroup,
      equipment,
      setNumber,
      weightKg: input.weightKg,
      reps: input.reps,
      rpe: input.rpe ?? null,
      isWarmup: input.isWarmup,
    };
  });
}

export async function nextSetNumberFor(userId: string, sessionId: string) {
  const [last] = await getDb().select({ setNumber: workoutSets.setNumber }).from(workoutSets)
    .where(and(eq(workoutSets.userId, userId), eq(workoutSets.sessionId, sessionId)))
    .orderBy(desc(workoutSets.setNumber)).limit(1);
  return (last?.setNumber ?? 0) + 1;
}
