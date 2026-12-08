/**
 * The on-device backend for offline mode. `localRequest` answers the same
 * paths, queries and bodies as the server's REST API, reading and writing
 * SQLite instead, so callers of `api` need no changes.
 */
import type { OfflineSnapshot } from './snapshot';

export type { OfflineData, OfflineProfile, OfflineSnapshot } from './snapshot';
export { OFFLINE_SNAPSHOT_FORMAT, OFFLINE_SNAPSHOT_VERSION } from './snapshot';

export interface LocalRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Same path the server would get, without query string, e.g. `/api/goals/abc`. */
  path: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
}

/** Answers like the server would. Throws `ApiError` with the server's status for 400/403/404. */
export async function localRequest<T>(request: LocalRequest): Promise<T> {
  throw new Error(`Offline mode can't answer ${request.method} ${request.path} yet`);
}

/** Every local record plus the profile, ready to write to a .json file. */
export async function exportSnapshot(): Promise<OfflineSnapshot> {
  throw new Error('Not implemented');
}

/** Validates unknown JSON (e.g. a picked file) and returns a snapshot, or throws with a readable message. */
export function parseSnapshot(input: unknown): OfflineSnapshot {
  void input;
  throw new Error('Not implemented');
}

/** Replaces all local data with the snapshot's, in one transaction. */
export async function importSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  void snapshot;
  throw new Error('Not implemented');
}

/** Deletes every local record. */
export async function wipeLocalData(): Promise<void> {
  throw new Error('Not implemented');
}
