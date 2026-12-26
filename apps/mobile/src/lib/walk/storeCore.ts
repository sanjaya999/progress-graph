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
import { decodeRoute, serializeWalk } from './codec.ts';
import { MAX_PREVIEW_POINTS, buildPreviewRoute, fastestKmPace, summarizeTrack } from './math.ts';
import { createWalkQueue } from './queue.ts';
import type { WalkQueue, WalkSyncTransport } from './queue.ts';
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
}

export const DEFAULT_WALK_SETTINGS: WalkSettings = {
  dailyStepTarget: 8000,
  saveToHealthConnect: false,
  autoPauseEnabled: true,
  mapNoticeSeen: false,
  weightPromptDismissed: false,
  lastKnownWeightKg: null,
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
  const activeWalks = params.walks.filter((w) => w.deletedAt === null);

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
      const routeEncoded = found.deletedAt === null && found.hasRoute ? await backend.readRoute(currentScope, id) : null;
      return serializeWalk({ ...found, routeEncoded });
    },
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
    const payload: PersistedWalkIndex = { walks: nextWalks, settings: nextSettings };
    await backend.writeIndex(scope, JSON.stringify(payload));
  }

  return {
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
        if (!trimmed) return;
        const scope = assertWritable();
        const target = walks.find((w) => w.id === id && w.deletedAt === null);
        if (!target || target.source !== 'app') return;
        const updated: WalkRecord = { ...target, title: trimmed, updatedAt: Date.now() };
        const nextWalks = walks.map((w) => (w.id === id ? updated : w));
        await persistIndex(scope, nextWalks, settings);
        walks = nextWalks;
        await walkQueue.enqueueUpsert(updated, false);
        publish();
        if (syncTransport) void walkQueue.drain(syncTransport);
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
        await walkQueue.enqueueDelete(id, now, false);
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
