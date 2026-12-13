/** Exercises, workouts, sets, variations and gym analytics, as progress-graph-web's `/api/gym/*` answer them. */
import {
  addDays,
  computeExerciseProgress,
  computeGymSummary,
  computeLoggedExercises,
  computeMuscleDistribution,
  computeVariationComparison,
  computeWeeklyVolume,
  createCustomExerciseSchema,
  createWorkoutSessionSchema,
  createWorkoutSetSchema,
  createWorkoutVariationSchema,
  exerciseListQuerySchema,
  findStarterExercise,
  flattenSessionSets,
  getLastSessionSetsByExercise,
  gymAnalyticsQuerySchema,
  reorderWorkoutVariationsSchema,
  splitKey,
  STARTER_EXERCISES,
  summarizeWorkoutSets,
  updateWorkoutSessionSchema,
  updateWorkoutSetSchema,
  updateWorkoutVariationSchema,
  variationComparisonQuerySchema,
  variationListQuerySchema,
  workoutListQuerySchema,
} from '@progress-graph/core';
import type { EquipmentType, MuscleGroup } from '@progress-graph/core';
import type { z } from 'zod';

import { generateUuid } from '../uuid';
import type { Db } from './db';
import { fail, now, readBody, readQuery, todayKey } from './http';
import type { Handler } from './http';
import type { Route } from './router';
import { byId, first, insert, isUniqueViolation, list, placeholders, remove, removeById, update } from './store';
import { exercises, sessions, sets, variations } from './tables';
import type { BindValue, ExerciseRecord, SessionRecord, SetRecord, VariationRecord } from './tables';

type SetInput = z.output<typeof createWorkoutSetSchema>;

export type WorkoutRecord = SessionRecord & { sets: SetRecord[]; totalVolumeKg: number; workingSetsCount: number };

const SET_ORDER = 'ORDER BY setNumber, createdAt, id';
const RANGE_DAYS = { '30d': 30, '90d': 90 } as const;
const WEEKLY_VOLUME_WEEKS = 12;

const customExercise = (exercise: ExerciseRecord) => ({ ...exercise, isCustom: true as const });

function workoutRecord(session: SessionRecord, sessionSets: SetRecord[]): WorkoutRecord {
  return { ...session, sets: sessionSets, ...summarizeWorkoutSets(sessionSets) };
}

/** Newest-first workouts with their ordered sets. */
export async function listWorkouts(db: Db, options: { limit?: number; dateKey?: string } = {}): Promise<WorkoutRecord[]> {
  const where = options.dateKey ? 'WHERE dateKey = ?' : '';
  const params: BindValue[] = options.dateKey ? [options.dateKey] : [];
  const sessionQuery = `${where} ORDER BY dateKey DESC, createdAt DESC, id DESC${options.limit === undefined ? '' : ` LIMIT ${options.limit}`}`;
  const sessionRows = await list(db, sessions, sessionQuery, ...params);
  if (sessionRows.length === 0) return [];

  const setRows = await list(
    db, sets,
    `WHERE sessionId IN (SELECT id FROM ${sessions.name} ${sessionQuery}) ${SET_ORDER}`,
    ...params,
  );
  const bySession = new Map<string, SetRecord[]>();
  for (const set of setRows) {
    const bucket = bySession.get(set.sessionId);
    if (bucket) bucket.push(set);
    else bySession.set(set.sessionId, [set]);
  }
  return sessionRows.map((session) => workoutRecord(session, bySession.get(session.id) ?? []));
}

function setsOf(db: Db, sessionId: string): Promise<SetRecord[]> {
  return list(db, sets, `WHERE sessionId = ? ${SET_ORDER}`, sessionId);
}

async function lookupWorkout(db: Db, id: string): Promise<WorkoutRecord | null> {
  const session = await byId(db, sessions, id);
  return session && workoutRecord(session, await setsOf(db, id));
}

async function findWorkout(db: Db, id: string): Promise<WorkoutRecord> {
  const workout = await lookupWorkout(db, id);
  if (!workout) fail(404, 'Workout not found');
  return workout;
}

async function assertWorkoutOwner(db: Db, id: string): Promise<void> {
  if (!(await byId(db, sessions, id))) fail(404, 'Workout not found');
}

async function assertVariation(db: Db, variationId: string | null | undefined): Promise<void> {
  if (variationId && !(await byId(db, variations, variationId))) {
    fail(400, 'Invalid input', [{ path: 'variationId', message: 'Unknown variation' }]);
  }
}

interface ExerciseSnapshot {
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
}

/** Each set's exercise name and type from the starter catalog, then the custom exercises. */
async function resolveSnapshots(db: Db, inputs: SetInput[]): Promise<Map<string, ExerciseSnapshot>> {
  const snapshots = new Map<string, ExerciseSnapshot>();
  const unknownIds = new Set<string>();
  for (const { exerciseId } of inputs) {
    const starter = findStarterExercise(exerciseId);
    if (starter) snapshots.set(exerciseId, { exerciseName: starter.name, muscleGroup: starter.muscleGroup, equipment: starter.equipment });
    else unknownIds.add(exerciseId);
  }
  if (unknownIds.size > 0) {
    const custom = await list(db, exercises, `WHERE id IN ${placeholders(unknownIds.size)}`, ...unknownIds);
    for (const row of custom) snapshots.set(row.id, { exerciseName: row.name, muscleGroup: row.muscleGroup, equipment: row.equipment });
  }
  return snapshots;
}

/**
 * Set rows to insert. A set without `setNumber` takes the next number after
 * `nextSetNumber` and the sets before it; `onlyIds` limits which rows are built
 * after numbering the whole request; `pathPrefix` locates errors in the body.
 */
async function buildSetRows(
  db: Db,
  sessionId: string,
  inputs: SetInput[],
  { nextSetNumber = 1, pathPrefix, onlyIds }: { nextSetNumber?: number; pathPrefix?: string; onlyIds?: ReadonlySet<string> } = {},
): Promise<SetRecord[]> {
  let next = nextSetNumber;
  const numbered = inputs.map((input, index) => {
    const setNumber = input.setNumber ?? next;
    next = Math.max(next, setNumber) + 1;
    return { input, index, setNumber };
  });
  const candidates = onlyIds
    ? numbered.filter(({ input }) => input.id !== undefined && onlyIds.has(input.id))
    : numbered;
  const snapshots = await resolveSnapshots(db, candidates.map(({ input }) => input));
  const createdAt = now();
  return candidates.map(({ input, index, setNumber }) => {
    const known = snapshots.get(input.exerciseId);
    const exerciseName = input.exerciseName ?? known?.exerciseName;
    const muscleGroup = input.muscleGroup ?? known?.muscleGroup;
    const equipment = input.equipment ?? known?.equipment;
    if (!exerciseName || !muscleGroup || !equipment) {
      fail(400, 'Invalid input', [{
        path: pathPrefix === undefined ? 'exerciseId' : `${pathPrefix}.${index}.exerciseId`,
        message: 'Unknown exercise. Use a catalog or custom exercise ID, or provide exerciseName, muscleGroup, and equipment.',
      }]);
    }
    return {
      id: input.id ?? generateUuid(),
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
      createdAt,
    };
  });
}

/** Inserts sets, as a 409 when a set id already belongs to another workout. */
async function insertSets(db: Db, rows: readonly SetRecord[], conflict?: 'IGNORE'): Promise<void> {
  try {
    for (const row of rows) await insert(db, sets, row, conflict);
  } catch (error) {
    if (isUniqueViolation(error)) fail(409, 'Conflict');
    throw error;
  }
}

/** The user's variations in saved order, for one split or all of them. */
async function listVariations(db: Db, split?: string): Promise<VariationRecord[]> {
  const key = split === undefined ? undefined : splitKey(split);
  const rows = (await list(db, variations)).map((row) => ({ row, key: splitKey(row.split) }));
  return rows
    .filter((entry) => key === undefined || entry.key === key)
    .sort((a, b) => compare(a.key, b.key) || a.row.position - b.row.position
      || compare(a.row.createdAt, b.row.createdAt) || compare(a.row.id, b.row.id))
    .map(({ row }) => row);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The split's other variation with this name, ignoring case, like the server's unique index. */
function nameTaken(siblings: readonly VariationRecord[], name: string, exceptId?: string): boolean {
  return siblings.some((sibling) => sibling.id !== exceptId && sibling.name.toLowerCase() === name.toLowerCase());
}

const listExercises: Handler = async (context) => {
  const { q, muscleGroup, equipment } = readQuery(exerciseListQuerySchema, context);
  const search = q.toLowerCase();
  const all = [
    ...(await list(context.db, exercises)).map(customExercise),
    ...STARTER_EXERCISES.map((exercise) => ({ ...exercise, notes: null, isCustom: false as const })),
  ];
  return {
    exercises: all
      .filter((exercise) => (!muscleGroup || exercise.muscleGroup === muscleGroup)
        && (!equipment || exercise.equipment === equipment)
        && [exercise.name, exercise.muscleGroup, exercise.equipment.replace(/_/g, ' ')]
          .some((value) => value.toLowerCase().includes(search)))
      .sort((a, b) => Number(b.isCustom) - Number(a.isCustom) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
  };
};

const createExercise: Handler = async (context) => {
  const input = readBody(createCustomExerciseSchema, context);
  const exercise: ExerciseRecord = { id: generateUuid(), ...input, notes: input.notes ?? null, createdAt: now() };
  await insert(context.db, exercises, exercise);
  return { exercise: customExercise(exercise) };
};

/** Logged sets keep their exercise snapshot, so history survives deletion. */
const removeExercise: Handler = async ({ db, params }) => {
  if (!(await removeById(db, exercises, params.id))) fail(404, 'Custom exercise not found');
  return { ok: true };
};

const listWorkoutsRoute: Handler = async (context) => {
  const { limit, dateKey } = readQuery(workoutListQuerySchema, context);
  return { workouts: await listWorkouts(context.db, { limit, dateKey }) };
};

const createWorkout: Handler = async (context) => {
  const { db } = context;
  const { id: clientId, sets: setInputs, ...input } = readBody(createWorkoutSessionSchema, context);
  const id = clientId ?? generateUuid();
  await assertVariation(db, input.variationId);

  // A replayed save adds only the sets the first attempt did not store.
  const saved = clientId ? await lookupWorkout(db, id) : null;
  if (saved) {
    const savedIds = new Set(saved.sets.map((set) => set.id));
    const missingIds = new Set(setInputs.flatMap((set) => (set.id && !savedIds.has(set.id) ? [set.id] : [])));
    if (missingIds.size === 0) return { workout: saved };
    await insertSets(db, await buildSetRows(db, id, setInputs, { pathPrefix: 'sets', onlyIds: missingIds }), 'IGNORE');
    const updated = await findWorkout(db, id);
    const updatedIds = new Set(updated.sets.map((set) => set.id));
    if ([...missingIds].some((setId) => !updatedIds.has(setId))) fail(409, 'Conflict');
    return { workout: updated };
  }

  const session: SessionRecord = {
    id,
    title: input.title,
    dateKey: input.dateKey,
    durationMin: input.durationMin ?? null,
    notes: input.notes ?? null,
    variationId: input.variationId ?? null,
    createdAt: now(),
  };
  const rows = await buildSetRows(db, id, setInputs, { pathPrefix: 'sets' });
  await insert(db, sessions, session);
  await insertSets(db, rows);
  return {
    workout: workoutRecord(session, clientId ? await setsOf(db, id) : [...rows].sort((a, b) => a.setNumber - b.setNumber)),
  };
};

const getWorkout: Handler = async ({ db, params }) => ({ workout: await findWorkout(db, params.id) });

/** With `sets`, every set is replaced, so a reopened workout saves whole and a retry lands the same way twice. */
const updateWorkout: Handler = async (context) => {
  const { db, params } = context;
  const { sets: setInputs, ...fields } = readBody(updateWorkoutSessionSchema, context);
  await assertVariation(db, fields.variationId);
  if (!setInputs) {
    if (!(await update(db, sessions, params.id, fields))) fail(404, 'Workout not found');
    return { workout: await findWorkout(db, params.id) };
  }

  await assertWorkoutOwner(db, params.id);
  const rows = await buildSetRows(db, params.id, setInputs, { pathPrefix: 'sets' });
  await remove(db, sets, 'WHERE sessionId = ?', params.id);
  await insertSets(db, rows);
  await update(db, sessions, params.id, fields);
  return { workout: await findWorkout(db, params.id) };
};

const removeWorkout: Handler = async ({ db, params }) => {
  if (!(await removeById(db, sessions, params.id))) fail(404, 'Workout not found');
  await remove(db, sets, 'WHERE sessionId = ?', params.id);
  return { ok: true };
};

const addSet: Handler = async (context) => {
  const { db, params } = context;
  const input = readBody(createWorkoutSetSchema, context);
  await assertWorkoutOwner(db, params.id);
  const savedSet = (setId: string) => first(db, sets, 'WHERE id = ? AND sessionId = ?', setId, params.id);
  const saved = input.id ? await savedSet(input.id) : null;
  if (saved) return { set: saved };

  let nextSetNumber = input.setNumber;
  if (nextSetNumber === undefined) {
    const last = await first(db, sets, 'WHERE sessionId = ? ORDER BY setNumber DESC', params.id);
    nextSetNumber = (last?.setNumber ?? 0) + 1;
  }
  const [row] = await buildSetRows(db, params.id, [input], { nextSetNumber });
  if (await insert(db, sets, row, input.id ? 'IGNORE' : undefined)) return { set: row };
  // The id already belongs to another workout's set.
  return fail(409, 'Conflict');
};

const updateSet: Handler = async (context) => {
  const set = await update(context.db, sets, context.params.id, readBody(updateWorkoutSetSchema, context));
  if (!set) fail(404, 'Set not found');
  return { set };
};

const removeSet: Handler = async ({ db, params }) => {
  if (!(await removeById(db, sets, params.id))) fail(404, 'Set not found');
  return { ok: true };
};

const listVariationsRoute: Handler = async (context) => {
  const { split } = readQuery(variationListQuerySchema, context);
  return { variations: await listVariations(context.db, split) };
};

/** Adds a variation at the end of its split. The split's first variation is its default. */
const createVariation: Handler = async (context) => {
  const { db } = context;
  const { isDefault: requested, ...input } = readBody(createWorkoutVariationSchema, context);
  const siblings = await listVariations(db, input.split);
  if (nameTaken(siblings, input.name)) fail(409, 'This split already has a variation with that name');
  const isDefault = siblings.length === 0 || requested === true;
  if (isDefault) {
    for (const sibling of siblings) if (sibling.isDefault) await update(db, variations, sibling.id, { isDefault: false });
  }
  const at = now();
  const variation: VariationRecord = {
    id: generateUuid(),
    ...input,
    isDefault,
    position: Math.max(-1, ...siblings.map((sibling) => sibling.position)) + 1,
    createdAt: at,
    updatedAt: at,
  };
  await insert(db, variations, variation);
  return { variation };
};

/** Renames, replaces the machines, or makes it the split's one default. */
const updateVariation: Handler = async (context) => {
  const { db, params } = context;
  const changes = readBody(updateWorkoutVariationSchema, context);
  const current = await byId(db, variations, params.id);
  if (!current) fail(404, 'Variation not found');
  const siblings = await listVariations(db, current.split);
  if (changes.name !== undefined && nameTaken(siblings, changes.name, current.id)) {
    fail(409, 'This split already has a variation with that name');
  }
  if (changes.isDefault) {
    for (const sibling of siblings) {
      if (sibling.id !== current.id && sibling.isDefault) await update(db, variations, sibling.id, { isDefault: false });
    }
  }
  return { variation: await update(db, variations, current.id, { ...changes, updatedAt: now() }) };
};

/** Its workouts stay and show as having no variation. */
const removeVariation: Handler = async ({ db, params }) => {
  await db.runAsync(`UPDATE ${sessions.name} SET variationId = NULL WHERE variationId = ?`, [params.id]);
  if (!(await removeById(db, variations, params.id))) fail(404, 'Variation not found');
  return { ok: true };
};

/** Saves the order of one split's variations: each one's position is its index in `ids`. */
const reorderVariations: Handler = async (context) => {
  const { db } = context;
  const { ids } = readBody(reorderWorkoutVariationsSchema, context);
  const owned = await list(db, variations, `WHERE id IN ${placeholders(ids.length)}`, ...ids);
  if (owned.length !== ids.length) fail(404, 'Variation not found');
  for (const [position, id] of ids.entries()) await update(db, variations, id, { position });
  return { variations: await listVariations(db) };
};

/** Each variation of a split side by side: days trained, average volume, and the change since its first day. */
const compareVariations: Handler = async (context) => {
  const { db } = context;
  const { split } = readQuery(variationComparisonQuerySchema, context);
  const [workouts, splitVariations] = await Promise.all([listWorkouts(db), listVariations(db, split)]);
  return { comparison: computeVariationComparison(workouts, splitVariations, split) };
};

const gymAnalytics: Handler = async (context) => {
  const { exerciseId, range, dateKey } = readQuery(gymAnalyticsQuerySchema, context);
  const today = dateKey ?? todayKey();
  const workouts = await listWorkouts(context.db);
  const allSets = flattenSessionSets(workouts);
  const rangeStart = range === 'all' ? undefined : addDays(today, 1 - RANGE_DAYS[range]);
  const rangeSets = rangeStart === undefined ? allSets : allSets.filter((set) => set.dateKey >= rangeStart);

  let exerciseProgress = null;
  if (exerciseId) {
    // Chart points follow the selected range; personal records are all-time.
    const { points } = computeExerciseProgress(rangeSets, exerciseId);
    const { personalRecords } = computeExerciseProgress(allSets, exerciseId);
    exerciseProgress = { exerciseId, points, personalRecords };
  }

  return {
    summary: computeGymSummary(workouts, today),
    weeklyVolume: computeWeeklyVolume(workouts, WEEKLY_VOLUME_WEEKS, today),
    muscleDistribution: computeMuscleDistribution(rangeSets),
    previousByExercise: getLastSessionSetsByExercise(workouts.filter((workout) => workout.dateKey !== today)),
    exerciseProgress,
    loggedExercises: computeLoggedExercises(allSets),
  };
};

export const gymRoutes: Route<Handler>[] = [
  { method: 'GET', pattern: '/api/gym/exercises', handler: listExercises },
  { method: 'POST', pattern: '/api/gym/exercises', handler: createExercise },
  { method: 'DELETE', pattern: '/api/gym/exercises/:id', handler: removeExercise },
  { method: 'GET', pattern: '/api/gym/workouts', handler: listWorkoutsRoute },
  { method: 'POST', pattern: '/api/gym/workouts', handler: createWorkout },
  { method: 'GET', pattern: '/api/gym/workouts/:id', handler: getWorkout },
  { method: 'PATCH', pattern: '/api/gym/workouts/:id', handler: updateWorkout },
  { method: 'DELETE', pattern: '/api/gym/workouts/:id', handler: removeWorkout },
  { method: 'POST', pattern: '/api/gym/workouts/:id/sets', handler: addSet },
  { method: 'PATCH', pattern: '/api/gym/sets/:id', handler: updateSet },
  { method: 'DELETE', pattern: '/api/gym/sets/:id', handler: removeSet },
  { method: 'GET', pattern: '/api/gym/variations', handler: listVariationsRoute },
  { method: 'POST', pattern: '/api/gym/variations', handler: createVariation },
  { method: 'PATCH', pattern: '/api/gym/variations/:id', handler: updateVariation },
  { method: 'DELETE', pattern: '/api/gym/variations/:id', handler: removeVariation },
  { method: 'PUT', pattern: '/api/gym/variations/order', handler: reorderVariations },
  { method: 'GET', pattern: '/api/gym/variations/compare', handler: compareVariations },
  { method: 'GET', pattern: '/api/gym/analytics', handler: gymAnalytics },
];
