/** Keeps finished walks in the account, so a new phone has them. Server side: docs/walks.md in the web repo. */
import { WalkTracker } from '../../../modules/walk-tracker';
import { ApiError, request } from '../api';
import { appMode, loadAppMode } from '../offline';
import { WalkRefused } from './queue';
import { getWalkStoreSnapshot, setWalkSyncTransport, syncWalkStore } from './store';
import type { WalkBackupServer, WalkChanges } from './storeCore';

const path = (id: string) => `/api/walks/${encodeURIComponent(id)}`;
/** A long walk on a slow connection. */
const timeoutMs = 60_000;

async function change(id: string, method: 'PUT' | 'DELETE', body: unknown): Promise<void> {
  try {
    await request(path(id), { method, body, timeoutMs });
  } catch (error) {
    // Too large, not valid, or the backup is full. Others can still go through.
    if (error instanceof ApiError && [400, 413, 422].includes(error.status)) throw new WalkRefused(error.message);
    throw error;
  }
}

const server: WalkBackupServer = {
  upsertWalk: (walk) => change(walk.id, 'PUT', walk),
  deleteWalk: (id, deletedAt) => change(id, 'DELETE', { deletedAt }),
  changes: (after) => request<WalkChanges>('/api/walks', { query: { after: String(after) }, timeoutMs }),
};

const EVERY_MS = 5 * 60_000;
const RETRY_MS = 30_000;
let lastTry = 0;

/** Call when the app comes to the front and whenever the server answers. Mostly does nothing. */
export async function backUpWalks(now = false): Promise<void> {
  if (!WalkTracker.available || !getWalkStoreSnapshot().scope) return;
  const wait = getWalkStoreSnapshot().pendingSyncCount > 0 ? RETRY_MS : EVERY_MS;
  if (!now && Date.now() - lastTry < wait) return;
  lastTry = Date.now();
  if ((appMode() ?? (await loadAppMode())) === 'offline') {
    setWalkSyncTransport(null);
    return;
  }
  setWalkSyncTransport(server);
  await syncWalkStore(server).catch(() => {});
}
