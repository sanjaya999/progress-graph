/**
 * Pure, testable walk store core (no React Native or Expo imports).
 *
 * Guarantees:
 * - Every attach, read and write is serialized on a single promise chain so
 *   operations always wait for the account's stored index to load and never
 *   race or overwrite an unloaded list with empty.
 * - Unreadable or corrupt persisted index data is NEVER overwritten with empty.
 * - Walk writes throw on missing scope or storage failure (never swallowed).
 * - The index stores compact figures, a preview route of at most 60 points,
 *   and `fastestKmSec`. Full routes live in per-walk files under
 *   `documentDirectory/walks/<account>/`, written atomically via temp + move.
 * - Deleting a walk removes its route file immediately; the tombstone keeps no
 *   route or preview route.
 * - The sync queue stores IDs only and hydrates the walk + route file on drain.
 */
import { decodeRoute, deserializeWalk, knownAboutSteps, serializeWalk } from './codec.ts';
import { MAX_PREVIEW_POINTS, buildPreviewRoute, defaultWalkTitle, fastestKmPace, summarizeTrack } from './math.ts';
import { WalkRefused, createWalkQueue } from './queue.ts';
import type { WalkQueue, WalkSyncTransport } from './queue.ts';
import { realWalks } from './ride.ts';
import { mergeDaySteps } from './steps.ts';
import type { WalkRecord } from './types.ts';

export interface WalkSettings {
  dailyStepTarget: number;
  /** Off until the user explicitly agrees to export finished walks to Health Connect. */
  saveToHealthConnect: boolean;
  autoPauseEnabled: boolean;
  /** True after the user has seen the one-line OpenFreeMap area-loading notice. */
  mapNoticeSeen: boolean;
  /** True if the user dismissed the one-time weight prompt. */
  weightPromptDismissed: boolean;
  /** Last known body weight in kg for this account, used offline for calorie estimates. */
  lastKnownWeightKg: number | null;
  /** Whether the live map is shown on the recording screen (default on, remembered per account). */
  showMapOnRecord: boolean;
  /** Whether "Hide start and end" (200 m privacy trim) is on in Share walk (default on, remembered per account). */
  shareHideEnds: boolean;
}

export const DEFAULT_WALK_SETTINGS: WalkSettings = {
  dailyStepTarget: 8000,
  saveToHealthConnect: false,
  autoPauseEnabled: true,
  mapNoticeSeen: false,
  weightPromptDismissed: false,
  lastKnownWeightKg: null,
  showMapOnRecord: true,
  shareHideEnds: true,
};

export interface WalkStoreSnapshot {
  scope: string | null;
  walks: readonly WalkRecord[];
  settings: WalkSettings;
  pendingSyncCount: number;
  storageCorrupt: boolean;
}

interface PersistedWalkIndex {
  walks: WalkRecord[];
  settings: WalkSettings;
  /** How far this phone has read the account's walks. */
  cursor?: number;
}

/** One page of changes from the account backup, oldest first. */
export interface WalkChanges {
  walks: readonly unknown[];
  deleted: readonly string[];
  after: number;
  more: boolean;
}

export interface WalkBackupServer extends WalkSyncTransport {
  changes(after: number): Promise<WalkChanges>;
}

export interface WalkStoreBackend {
  readIndex: (scope: string) => Promise<string | null>;
  writeIndex: (scope: string, value: string) => Promise<void>;
  readQueue: (scope: string) => Promise<string | null>;
  writeQueue: (scope: string, value: string) => Promise<void>;
  writeRoute: (scope: string, walkId: string, encoded: string) => Promise<void>;
  readRoute: (scope: string, walkId: string) => Promise<string | null>;
  deleteRoute: (scope: string, walkId: string) => Promise<void>;
}

/** Resolves effective body weight: prefers live API value, falls back to cached per-account weight when offline. */
export function resolveWalkWeight(apiWeightKg: number | null, cachedWeightKg: number | null): number | null {
  if (apiWeightKg !== null && Number.isFinite(apiWeightKg) && apiWeightKg > 0) return apiWeightKg;
  if (cachedWeightKg !== null && Number.isFinite(cachedWeightKg) && cachedWeightKg > 0) return cachedWeightKg;
  return null;
}

/** Pure helper for auto-goal evaluation: missing day data stays null (unknown), never 0. */
export function computeWalkGoalFacts(params: {
  dateKeys: readonly string[];
  walks: readonly WalkRecord[];
  dailyStepTarget: number;
  healthConnectReadGranted: boolean;
  activityRecognition: boolean;
  hcDays: ReadonlyArray<{ dateKey: string; steps: number; distanceM: number }>;
  sensorMap: Readonly<Record<string, number>>;
}): Record<string, { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null }> {
  const out: Record<string, { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null }> = {};
  const hcMap = new Map(params.hcDays.map((d) => [d.dateKey, d]));
  const activeWalks = realWalks(params.walks);

  for (const dateKey of params.dateKeys) {
    const dayWalks = activeWalks.filter((w) => w.dateKey === dateKey);
    const hc = hcMap.get(dateKey);
    const sensor = params.sensorMap[dateKey];

    const merged = mergeDaySteps({
      dateKey,
      healthConnectSteps: params.healthConnectReadGranted && hc !== undefined ? hc.steps : null,
      healthConnectDistanceM: params.healthConnectReadGranted && hc !== undefined ? hc.distanceM : null,
      sensorSteps: params.activityRecognition && sensor !== undefined ? sensor : null,
      appWalks: dayWalks,
    });

    const walkDistM = dayWalks.reduce((sum, w) => sum + w.distanceM, 0);
    const walkMovingMs = dayWalks.reduce((sum, w) => sum + w.movingMs, 0);
    const hasHcDist = params.healthConnectReadGranted && hc !== undefined;

    out[dateKey] = {
      steps: merged ? merged.steps : null,
      targetSteps: params.dailyStepTarget,
      walkKm: dayWalks.length > 0 || hasHcDist ? Math.max(walkDistM, hc?.distanceM ?? 0) / 1000 : null,
      walkMin: dayWalks.length > 0 ? walkMovingMs / 60_000 : null,
    };
  }
  return out;
}

function buildIndexEntry(walk: WalkRecord, fullRoute: string | null): WalkRecord {
  if (walk.deletedAt !== null) {
    return {
      ...walk,
      routeEncoded: null,
      hasRoute: false,
      previewRoute: null,
    };
  }

  let previewRoute = walk.previewRoute ?? null;
  let fastestKmSec = walk.fastestKmSec ?? null;

  if (fullRoute && (previewRoute === null || fastestKmSec === null)) {
    try {
      const pts = decodeRoute(fullRoute);
      if (previewRoute === null) previewRoute = buildPreviewRoute(pts, MAX_PREVIEW_POINTS);
      if (fastestKmSec === null) {
        const summary = summarizeTrack(pts, {
          steps: walk.steps,
          weightKg: walk.weightKg,
          startedAt: walk.startedAt,
          endedAt: walk.endedAt,
        });
        fastestKmSec = fastestKmPace(summary.splits, walk.distanceM, walk.avgPaceSecPerKm);
      }
    } catch {
      // Fall back to avgPace below.
    }
  }

  if (fastestKmSec === null && walk.distanceM >= 1000 && walk.avgPaceSecPerKm !== null && walk.avgPaceSecPerKm > 0) {
    fastestKmSec = Math.round(walk.avgPaceSecPerKm * 10) / 10;
  }

  return {
    ...walk,
    routeEncoded: null,
    hasRoute: Boolean(fullRoute || walk.hasRoute),
    previewRoute,
    fastestKmSec,
  };
}

export function createWalkStore(backend: WalkStoreBackend) {
  const listeners = new Set<() => void>();
  let currentScope: string | null = null;
  let walks: WalkRecord[] = [];
  let settings: WalkSettings = { ...DEFAULT_WALK_SETTINGS };
  let storageCorrupt = false;
  let syncTransport: WalkSyncTransport | null = null;
  let opChain: Promise<unknown> = Promise.resolve();
  let cursor = 0;
  let syncing: { scope: string | null; done: Promise<void> } | null = null;

  let snapshot: WalkStoreSnapshot = {
    scope: null,
    walks: [],
    settings: { ...DEFAULT_WALK_SETTINGS },
    pendingSyncCount: 0,
    storageCorrupt: false,
  };

  const walkQueue: WalkQueue = createWalkQueue({
    read: () => (currentScope ? backend.readQueue(currentScope) : Promise.resolve(null)),
    write: (value) =>
      currentScope ? backend.writeQueue(currentScope, value) : Promise.reject(new Error('No active account scope')),
    loadWalk: async (id) => {
      if (!currentScope) return null;
      const found = walks.find((w) => w.id === id);
      if (!found) return null;
      if (found.deletedAt !== null) return null;
      const routeEncoded = found.hasRoute ? await backend.readRoute(currentScope, id) : null;
      // Never replace a backup that has the route with one that lost it.
      if (found.hasRoute && routeEncoded === null && found.backedUpAt) throw new WalkRefused('Route file is missing');
      return serializeWalk({ ...found, routeEncoded });
    },
    confirmed: (id, updatedAt) =>
      enqueueOp(async () => {
        const scope = assertWritable();
        const nextWalks =
          updatedAt === null
            ? walks.filter((w) => w.id !== id || w.deletedAt === null)
            : walks.map((w) => (w.id === id ? { ...w, backedUpAt: updatedAt } : w));
        await persistIndex(scope, nextWalks, settings);
        walks = nextWalks;
        publish();
      }),
  });

  function publish(): void {
    snapshot = {
      scope: currentScope,
      walks,
      settings,
      pendingSyncCount: walkQueue.pendingCount(),
      storageCorrupt,
    };
    listeners.forEach((listener) => listener());
  }

  function enqueueOp<T>(fn: () => Promise<T>): Promise<T> {
    const next = opChain.then(fn, fn);
    opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function assertWritable(): string {
    if (!currentScope) throw new Error('No active account scope for walk storage');
    if (storageCorrupt) throw new Error('Walk storage is unreadable and will not be overwritten');
    return currentScope;
  }

  async function persistIndex(scope: string, nextWalks: WalkRecord[], nextSettings: WalkSettings): Promise<void> {
    const payload: PersistedWalkIndex = { walks: nextWalks, settings: nextSettings, cursor };
    await backend.writeIndex(scope, JSON.stringify(payload));
  }

  /** Queues what the backup lacks, also when the app stopped between saving a walk and queueing it. */
  function queueMissing(): Promise<void> {
    return enqueueOp(async () => {
      if (!currentScope || storageCorrupt) return;
      const waiting = new Set(walkQueue.entries().map((e) => e.op.id));
      for (const walk of walks) {
        if (walk.source !== 'app' || waiting.has(walk.id)) continue;
        const known = walk.backedUpAt !== undefined;
        if (walk.deletedAt !== null) {
          if (known) await walkQueue.enqueueDelete(walk.id, walk.deletedAt, true);
        } else if (walk.backedUpAt !== walk.updatedAt) {
          await walkQueue.enqueueUpsert(walk, known);
        }
      }
      publish();
    });
  }

  /** Changes a walk of our own, here and in the backup. */
  async function change(id: string, patch: Partial<WalkRecord>): Promise<void> {
    const scope = assertWritable();
    const target = walks.find((w) => w.id === id && w.deletedAt === null);
    if (!target || target.source !== 'app') return;
    const updated: WalkRecord = { ...target, ...patch, updatedAt: Date.now() };
    const nextWalks = walks.map((w) => (w.id === id ? updated : w));
    await persistIndex(scope, nextWalks, settings);
    walks = nextWalks;
    await walkQueue.enqueueUpsert(updated, target.backedUpAt !== undefined);
    publish();
    if (syncTransport) void walkQueue.drain(syncTransport);
  }

  /** Takes over what other phones saved, renamed or deleted. The newer version of a walk stays. */
  async function merge(page: WalkChanges): Promise<void> {
    const scope = assertWritable();
    const byId = new Map(walks.map((w) => [w.id, w]));
    for (const raw of page.walks) {
      let walk: WalkRecord;
      try {
        walk = deserializeWalk(raw);
      } catch {
        // Written by a newer app. Unknown here, and safe on the server.
        continue;
      }
      const mine = byId.get(walk.id);
      if (mine && (mine.deletedAt !== null || mine.updatedAt >= walk.updatedAt)) {
        if (mine.deletedAt === null) byId.set(walk.id, { ...mine, backedUpAt: walk.updatedAt });
        continue;
      }
      if (walk.routeEncoded) await backend.writeRoute(scope, walk.id, walk.routeEncoded);
      byId.set(walk.id, {
        // A server from before these fields sends the walk without them.
        ...(mine ? knownAboutSteps(mine) : {}),
        ...buildIndexEntry(walk, walk.routeEncoded),
        backedUpAt: walk.updatedAt,
        ...(mine?.savedToHealthConnect ? { savedToHealthConnect: true } : {}),
      });
    }
    for (const id of page.deleted) {
      if (!byId.has(id)) continue;
      await backend.deleteRoute(scope, id);
      byId.delete(id);
    }
    const previous = cursor;
    cursor = Math.max(cursor, page.after);
    const nextWalks = [...byId.values()].sort((a, b) => b.startedAt - a.startedAt);
    try {
      await persistIndex(scope, nextWalks, settings);
    } catch (error) {
      cursor = previous;
      throw error;
    }
    walks = nextWalks;
    publish();
  }

  async function syncWith(server: WalkBackupServer): Promise<void> {
    await queueMissing();
    const scope = currentScope;
    if (!scope || storageCorrupt) return;
    await walkQueue.drain(server);
    publish();
    let more = true;
    while (more && currentScope === scope) {
      const page = await server.changes(cursor);
      await enqueueOp(async () => {
        if (currentScope === scope) await merge(page);
      });
      more = page.more && page.after > 0;
    }
  }

  return {
    /** Sends what waits, then reads what changed elsewhere. Rejects when the server cannot be reached. */
    sync(server: WalkBackupServer): Promise<void> {
      if (syncing && syncing.scope === currentScope) return syncing.done;
      // Another account's sync ends first; it stops at its next step.
      const before = syncing?.done.catch(() => undefined) ?? Promise.resolve();
      const run = { scope: currentScope, done: before.then(() => syncWith(server)) };
      syncing = run;
      return run.done.finally(() => {
        if (syncing === run) syncing = null;
      });
    },

    getSnapshot(): WalkStoreSnapshot {
      return snapshot;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setSyncTransport(transport: WalkSyncTransport | null): void {
      syncTransport = transport;
    },

    getQueue(): WalkQueue {
      return walkQueue;
    },

    attach(scope: string | null): Promise<void> {
      return enqueueOp(async () => {
        if (currentScope === scope && !storageCorrupt) return;
        currentScope = scope;
        walks = [];
        settings = { ...DEFAULT_WALK_SETTINGS };
        cursor = 0;
        storageCorrupt = false;
        await walkQueue.attach(scope);

        if (scope) {
          let raw: string | null;
          try {
            raw = await backend.readIndex(scope);
          } catch {
            storageCorrupt = true;
            publish();
            return;
          }

          if (raw !== null) {
            let parsed: unknown;
            try {
              parsed = JSON.parse(raw);
            } catch {
              storageCorrupt = true;
              publish();
              return;
            }
            if (
              !parsed ||
              typeof parsed !== 'object' ||
              !Array.isArray((parsed as Partial<PersistedWalkIndex>).walks)
            ) {
              storageCorrupt = true;
              publish();
              return;
            }
            const data = parsed as PersistedWalkIndex;
            cursor = typeof data.cursor === 'number' && data.cursor > 0 ? data.cursor : 0;
            let migrated = false;
            const nextWalks: WalkRecord[] = [];
            for (const item of data.walks) {
              if (item.deletedAt !== null) {
                if (item.routeEncoded || item.previewRoute || item.hasRoute) {
                  await backend.deleteRoute(scope, item.id).catch(() => {});
                  migrated = true;
                }
                nextWalks.push(buildIndexEntry(item, null));
              } else if (item.routeEncoded) {
                // Migrate legacy inline route to per-walk file.
                await backend.writeRoute(scope, item.id, item.routeEncoded);
                nextWalks.push(buildIndexEntry(item, item.routeEncoded));
                migrated = true;
              } else {
                nextWalks.push(buildIndexEntry(item, null));
              }
            }
            walks = nextWalks;
            settings = { ...DEFAULT_WALK_SETTINGS, ...(data.settings ?? {}) };
            if (migrated) {
              await persistIndex(scope, walks, settings).catch(() => {});
            }
          }
        }
        publish();
      });
    },

    updateSettings(patch: Partial<WalkSettings>): Promise<void> {
      return enqueueOp(async () => {
        const scope = assertWritable();
        const nextSettings = { ...settings, ...patch };
        await persistIndex(scope, walks, nextSettings);
        settings = nextSettings;
        publish();
      });
    },

    saveFinishedWalk(walk: WalkRecord): Promise<void> {
      return enqueueOp(async () => {
        const scope = assertWritable();
        const fullRoute = walk.routeEncoded;
        if (fullRoute) {
          await backend.writeRoute(scope, walk.id, fullRoute);
        }
        const indexEntry = buildIndexEntry(walk, fullRoute);
        const nextWalks = [indexEntry, ...walks.filter((w) => w.id !== walk.id)];
        await persistIndex(scope, nextWalks, settings);
        walks = nextWalks;
        await walkQueue.enqueueUpsert(indexEntry, false);
        publish();
        if (syncTransport) void walkQueue.drain(syncTransport);
      });
    },

    renameWalk(id: string, title: string): Promise<void> {
      return enqueueOp(async () => {
        const trimmed = title.trim();
        if (trimmed) await change(id, { title: trimmed });
      });
    },

    /** "It was a walk": it counts again, and is never taken for a ride any more. */
    confirmWalk(id: string): Promise<void> {
      return enqueueOp(async () => {
        const walk = walks.find((w) => w.id === id);
        const isNamedRide = walk !== undefined && walk.title === defaultWalkTitle(walk.startedAt, 'ride');
        await change(id, { confirmedWalk: true, ...(isNamedRide ? { title: defaultWalkTitle(walk.startedAt) } : {}) });
      });
    },

    deleteWalk(id: string): Promise<void> {
      return enqueueOp(async () => {
        const scope = assertWritable();
        const target = walks.find((w) => w.id === id && w.deletedAt === null);
        if (!target || target.source !== 'app') return;
        await backend.deleteRoute(scope, id);
        const now = Date.now();
        const tombstone: WalkRecord = {
          ...target,
          deletedAt: now,
          updatedAt: now,
          routeEncoded: null,
          hasRoute: false,
          previewRoute: null,
        };
        const nextWalks = walks.map((w) => (w.id === id ? tombstone : w));
        await persistIndex(scope, nextWalks, settings);
        walks = nextWalks;
        await walkQueue.enqueueDelete(id, now, target.backedUpAt !== undefined);
        publish();
        if (syncTransport) void walkQueue.drain(syncTransport);
      });
    },

    markWalkSavedToHealthConnect(id: string): Promise<void> {
      return enqueueOp(async () => {
        const scope = assertWritable();
        const nextWalks = walks.map((w) => (w.id === id ? { ...w, savedToHealthConnect: true } : w));
        await persistIndex(scope, nextWalks, settings);
        walks = nextWalks;
        publish();
      });
    },

    readWalkRoute(id: string): Promise<string | null> {
      return enqueueOp(async () => {
        if (!currentScope) return null;
        return backend.readRoute(currentScope, id);
      });
    },

    /** Waits for all queued store operations (including attach) to finish. */
    whenReady(): Promise<void> {
      return enqueueOp(async () => undefined);
    },
  };
}
