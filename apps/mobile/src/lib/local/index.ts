/**
 * The on-device backend for offline mode. `localRequest` answers the same
 * paths, queries and bodies as the server's REST API, reading and writing
 * SQLite instead, so callers of `api` need no changes.
 */
import { ApiError } from '../api';
import { database, write } from './db';
import type { Db } from './db';
import { gymRoutes, listWorkouts } from './gym';
import type { Handler } from './http';
import { nutritionRoutes } from './nutrition';
import { readOfflineProfile, writeOfflineProfile } from './profile';
import { progressRoutes } from './progress';
import { createRouter } from './router';
import { settingsRoutes } from './settings';
import type { OfflineData, OfflineSnapshot } from './snapshot';
import { OFFLINE_SNAPSHOT_FORMAT, OFFLINE_SNAPSHOT_VERSION } from './snapshot';
import { parseSnapshot as parseSnapshotFile, toRecords } from './snapshotFile';
import { first, insert, insertAll, list, remove } from './store';
import { taskRoutes } from './tasks';
import {
  TABLES,
  calorieLogs,
  checkIns,
  collections,
  exercises,
  foods,
  goals,
  meals,
  notes,
  preferences,
  reminders,
  sessions,
  sets,
  targets,
  tasks,
  variations,
  waterLogs,
  weightLogs,
} from './tables';

export type { OfflineData, OfflineProfile, OfflineSnapshot } from './snapshot';
export { OFFLINE_SNAPSHOT_FORMAT, OFFLINE_SNAPSHOT_VERSION } from './snapshot';
export { clearOfflineProfile, readOfflineProfile, writeOfflineProfile } from './profile';

export interface LocalRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Same path the server would get, without query string, e.g. `/api/goals/abc`. */
  path: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
}

const matchRoute = createRouter<Handler>([...progressRoutes, ...gymRoutes, ...nutritionRoutes, ...settingsRoutes, ...taskRoutes]);

/** Answers like the server would. Throws `ApiError` with the server's status for 400/403/404. */
export async function localRequest<T>(request: LocalRequest): Promise<T> {
  const match = matchRoute(request.method, request.path);
  if (match.kind !== 'found') {
    const status = match.kind === 'not_found' ? 404 : 405;
    throw new ApiError(status, `Request failed (${status})`);
  }
  const query = Object.fromEntries(
    Object.entries(request.query ?? {}).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  // The server receives JSON, so undefined fields are absent and every value is plain data.
  const body: unknown = request.body === undefined ? undefined : JSON.parse(JSON.stringify(request.body));
  const run = (db: Db) => match.handler({ db, params: match.params, query, body });
  try {
    const result = request.method === 'GET' ? await run(await database()) : await write(run);
    return JSON.parse(JSON.stringify(result)) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.warn('Offline request failed', request.method, request.path, error);
    throw new ApiError(500, 'Internal server error');
  }
}

/** Every local record plus the profile, ready to write to a .json file. */
export async function exportSnapshot(): Promise<OfflineSnapshot> {
  const profile = await readOfflineProfile();
  if (!profile) throw new Error('There is no offline profile on this device to export.');
  // One transaction, so a write landing mid-export can't split the file.
  const data = await write(async (db): Promise<OfflineData> => ({
    goals: await list(db, goals, 'ORDER BY createdAt, id'),
    checkIns: await list(db, checkIns, 'ORDER BY periodKey, goalId'),
    notes: await list(db, notes, 'ORDER BY dateKey'),
    collections: await list(db, collections, 'ORDER BY createdAt, id'),
    exercises: (await list(db, exercises, 'ORDER BY createdAt, id')).map((exercise) => ({ ...exercise, isCustom: true })),
    workouts: await listWorkouts(db),
    variations: await list(db, variations, 'ORDER BY createdAt, id'),
    calorieLogs: await list(db, calorieLogs, 'ORDER BY dateKey, createdAt, id'),
    foods: (await list(db, foods, 'ORDER BY createdAt, id')).map((food) => ({ ...food, isCustom: true })),
    meals: await list(db, meals, 'ORDER BY createdAt, id'),
    waterLogs: await list(db, waterLogs, 'ORDER BY dateKey, createdAt, id'),
    weightLogs: await list(db, weightLogs, 'ORDER BY dateKey'),
    reminders: await list(db, reminders, 'ORDER BY createdAt, id'),
    tasks: await list(db, tasks, 'ORDER BY createdAt, id'),
    nutritionTarget: await first(db, targets),
    preferences: await first(db, preferences),
  }));
  return {
    format: OFFLINE_SNAPSHOT_FORMAT,
    version: OFFLINE_SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    profile,
    data,
  };
}

/** Validates unknown JSON (e.g. a picked file) and returns a snapshot, or throws with a readable message. */
export function parseSnapshot(input: unknown): OfflineSnapshot {
  return parseSnapshotFile(input);
}

async function clearTables(db: Db): Promise<void> {
  for (const table of TABLES) await remove(db, table, '');
}

/** Replaces all local data with the snapshot's, in one transaction. Importing the same file twice changes nothing. */
export async function importSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  // Checked again: the rows must satisfy the schema whatever built this object.
  const parsed = parseSnapshotFile(snapshot);
  const records = toRecords(parsed);
  await write(async (db) => {
    await clearTables(db);
    await insertAll(db, goals, records.goals);
    await insertAll(db, checkIns, records.checkIns);
    await insertAll(db, notes, records.notes);
    await insertAll(db, collections, records.collections);
    await insertAll(db, exercises, records.exercises);
    await insertAll(db, sessions, records.sessions);
    await insertAll(db, sets, records.sets);
    await insertAll(db, variations, records.variations);
    await insertAll(db, calorieLogs, records.calorieLogs);
    await insertAll(db, foods, records.foods);
    await insertAll(db, meals, records.meals);
    await insertAll(db, waterLogs, records.waterLogs);
    await insertAll(db, weightLogs, records.weightLogs);
    await insertAll(db, reminders, records.reminders);
    await insertAll(db, tasks, records.tasks);
    if (records.target) await insert(db, targets, records.target);
    if (records.preferences) await insert(db, preferences, records.preferences);
  });
  await writeOfflineProfile(parsed.profile);
}

/** Deletes every local record. The profile stays; `clearOfflineProfile` removes it. */
export async function wipeLocalData(): Promise<void> {
  await write(clearTables);
}
