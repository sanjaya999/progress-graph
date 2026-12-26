/**
 * Account-scoped local persistence for walks, daily settings and the backup
 * sync queue. Attached in `attachSession` and detached in `detachSession` so
 * signing out or switching accounts never exposes one person's walks to another.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { WalkTracker } from '../../../modules/walk-tracker';
import { STORAGE_KEYS, readJson, writeJson } from '../storage';
import { createWalkQueue } from './queue';
import type { WalkQueue, WalkSyncTransport } from './queue';
import { mergeDaySteps } from './steps';
import type { WalkRecord } from './types';

export interface WalkSettings {
  dailyStepTarget: number;
  /** Off until the user explicitly agrees to export finished walks to Health Connect. */
  saveToHealthConnect: boolean;
  autoPauseEnabled: boolean;
  /** True after the user has seen the one-line OpenFreeMap area-loading notice. */
  mapNoticeSeen: boolean;
  /** True if the user dismissed the one-time weight prompt. */
  weightPromptDismissed: boolean;
}

export const DEFAULT_WALK_SETTINGS: WalkSettings = {
  dailyStepTarget: 8000,
  saveToHealthConnect: false,
  autoPauseEnabled: true,
  mapNoticeSeen: false,
  weightPromptDismissed: false,
};

export interface WalkStoreSnapshot {
  scope: string | null;
  walks: readonly WalkRecord[];
  settings: WalkSettings;
  pendingSyncCount: number;
}

interface PersistedWalkData {
  walks: WalkRecord[];
  settings: WalkSettings;
}

const listeners = new Set<() => void>();
let currentScope: string | null = null;
let walks: WalkRecord[] = [];
let settings: WalkSettings = DEFAULT_WALK_SETTINGS;
let snapshot: WalkStoreSnapshot = {
  scope: null,
  walks: [],
  settings: DEFAULT_WALK_SETTINGS,
  pendingSyncCount: 0,
};

const walkQueue: WalkQueue = createWalkQueue({
  read: () => (currentScope ? AsyncStorage.getItem(`${STORAGE_KEYS.walkQueue}:${currentScope}`) : Promise.resolve(null)),
  write: (value) =>
    currentScope ? AsyncStorage.setItem(`${STORAGE_KEYS.walkQueue}:${currentScope}`, value) : Promise.resolve(),
});

/** Network transport hook: null until the server backup API is wired up. */
let syncTransport: WalkSyncTransport | null = null;

export function setWalkSyncTransport(transport: WalkSyncTransport | null): void {
  syncTransport = transport;
}

function publish(): void {
  snapshot = {
    scope: currentScope,
    walks,
    settings,
    pendingSyncCount: walkQueue.pendingCount(),
  };
  listeners.forEach((listener) => listener());
}

async function persist(): Promise<void> {
  if (!currentScope) return;
  await writeJson(`${STORAGE_KEYS.walkData}:${currentScope}`, { walks, settings } satisfies PersistedWalkData);
}

export function getWalkStoreSnapshot(): WalkStoreSnapshot {
  return snapshot;
}

export function useWalkStore(): WalkStoreSnapshot {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getWalkStoreSnapshot,
  );
}

export async function attachWalkStore(scope: string | null): Promise<void> {
  if (currentScope === scope) return;
  currentScope = scope;
  walks = [];
  settings = DEFAULT_WALK_SETTINGS;
  await walkQueue.attach(scope);
  if (scope) {
    const stored = await readJson<PersistedWalkData>(`${STORAGE_KEYS.walkData}:${scope}`);
    if (currentScope === scope && stored) {
      walks = Array.isArray(stored.walks) ? stored.walks : [];
      settings = { ...DEFAULT_WALK_SETTINGS, ...(stored.settings ?? {}) };
    }
  }
  publish();
}

export async function updateWalkSettings(patch: Partial<WalkSettings>): Promise<void> {
  settings = { ...settings, ...patch };
  publish();
  await persist();
}

/** Saves a finished app-recorded walk locally and queues it for account backup. */
export async function saveFinishedWalk(walk: WalkRecord): Promise<void> {
  if (!currentScope) return;
  walks = [walk, ...walks.filter((w) => w.id !== walk.id)];
  await walkQueue.enqueueUpsert(walk, false);
  publish();
  await persist();
  if (syncTransport) void walkQueue.drain(syncTransport);
}

/** Renames an app-recorded walk, updates `updatedAt`, and queues the update. */
export async function renameWalk(id: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) return;
  const target = walks.find((w) => w.id === id && w.deletedAt === null);
  if (!target || target.source !== 'app') return;
  const updated: WalkRecord = { ...target, title: trimmed, updatedAt: Date.now() };
  walks = walks.map((w) => (w.id === id ? updated : w));
  await walkQueue.enqueueUpsert(updated, false);
  publish();
  await persist();
  if (syncTransport) void walkQueue.drain(syncTransport);
}

/** Marks an app-recorded walk as deleted (tombstone survives until synced) and queues delete. */
export async function deleteWalk(id: string): Promise<void> {
  const target = walks.find((w) => w.id === id && w.deletedAt === null);
  if (!target || target.source !== 'app') return;
  const now = Date.now();
  walks = walks.map((w) => (w.id === id ? { ...w, deletedAt: now, updatedAt: now } : w));
  await walkQueue.enqueueDelete(id, now, false);
  publish();
  await persist();
  if (syncTransport) void walkQueue.drain(syncTransport);
}

export async function markWalkSavedToHealthConnect(id: string): Promise<void> {
  walks = walks.map((w) => (w.id === id ? { ...w, savedToHealthConnect: true } : w));
  publish();
  await persist();
}

export function getWalkQueue(): WalkQueue {
  return walkQueue;
}

/**
 * Reads per-day walk & step facts for auto-goal evaluation.
 * Missing permissions or missing sensor data stay `null` (unknown) so a goal
 * is never marked failed without evidence.
 */
export async function readWalkGoalFacts(
  dateKeys: readonly string[],
  accountId: string | null,
): Promise<Record<string, { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null }>> {
  const out: Record<string, { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null }> = {};
  if (!WalkTracker.available || !accountId) return out;

  const status = await WalkTracker.getPermissionsStatus();
  const hcDays = status.healthConnectReadGranted ? await WalkTracker.readHealthConnectDays(30) : [];
  const hcMap = new Map(hcDays.map((d) => [d.dateKey, d]));
  const sensorMap = status.activityRecognition ? WalkTracker.getSensorDailySteps(accountId) : {};
  const hasAnyStepSource = status.healthConnectReadGranted || status.activityRecognition;
  const activeWalks = walks.filter((w) => w.deletedAt === null);

  for (const dateKey of dateKeys) {
    const dayWalks = activeWalks.filter((w) => w.dateKey === dateKey);
    const hc = hcMap.get(dateKey);
    const sensor = sensorMap[dateKey];
    const merged = mergeDaySteps({
      dateKey,
      healthConnectSteps: status.healthConnectReadGranted ? (hc?.steps ?? 0) : null,
      healthConnectDistanceM: status.healthConnectReadGranted ? (hc?.distanceM ?? 0) : null,
      sensorSteps: status.activityRecognition && sensor !== undefined ? sensor : null,
      appWalks: dayWalks,
    });

    const walkDistM = dayWalks.reduce((sum, w) => sum + w.distanceM, 0);
    const walkMovingMs = dayWalks.reduce((sum, w) => sum + w.movingMs, 0);
    const hcDistM = hc?.distanceM ?? 0;

    out[dateKey] = {
      steps: merged ? merged.steps : hasAnyStepSource ? 0 : null,
      targetSteps: settings.dailyStepTarget,
      walkKm: dayWalks.length > 0 || status.healthConnectReadGranted ? Math.max(walkDistM, hcDistM) / 1000 : null,
      walkMin: dayWalks.length > 0 ? walkMovingMs / 60_000 : null,
    };
  }
  return out;
}
