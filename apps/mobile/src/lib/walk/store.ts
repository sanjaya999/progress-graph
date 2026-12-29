/**
 * Account-scoped local persistence for walks, daily settings and the backup
 * sync queue. Attached in `attachSession` and detached in `detachSession` so
 * signing out or switching accounts never exposes one person's walks to another.
 *
 * Full routes live in per-walk files under `documentDirectory/walks/<account>/`
 * written atomically via temp file + move. AsyncStorage holds only the compact
 * walk index, settings, and ID-only sync queue.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { WalkTracker } from '../../../modules/walk-tracker';
import { STORAGE_KEYS } from '../storage';
import type { WalkQueue, WalkSyncTransport } from './queue';
import {
  DEFAULT_WALK_SETTINGS,
  computeWalkGoalFacts,
  createWalkStore,
  resolveWalkWeight,
} from './storeCore';
import type { WalkBackupServer, WalkSettings, WalkStoreSnapshot } from './storeCore';
import type { WalkRecord } from './types';

export { DEFAULT_WALK_SETTINGS, computeWalkGoalFacts, resolveWalkWeight };
export type { WalkSettings, WalkStoreSnapshot };

function safeSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'default';
}

function walkAccountDir(scope: string): string {
  const base = FileSystem.documentDirectory;
  if (!base) throw new Error('Document directory unavailable');
  return `${base}walks/${safeSegment(scope)}/`;
}

/** Every walk of a deleted account. */
export const deleteWalkFiles = (scope: string) => FileSystem.deleteAsync(walkAccountDir(scope), { idempotent: true });

function walkRoutePath(scope: string, walkId: string): string {
  return `${walkAccountDir(scope)}${safeSegment(walkId)}.route`;
}

const store = createWalkStore({
  readIndex: (scope) => AsyncStorage.getItem(`${STORAGE_KEYS.walkData}:${scope}`),
  writeIndex: (scope, value) => AsyncStorage.setItem(`${STORAGE_KEYS.walkData}:${scope}`, value),
  readQueue: (scope) => AsyncStorage.getItem(`${STORAGE_KEYS.walkQueue}:${scope}`),
  writeQueue: (scope, value) => AsyncStorage.setItem(`${STORAGE_KEYS.walkQueue}:${scope}`, value),
  async writeRoute(scope, walkId, encoded) {
    const dir = walkAccountDir(scope);
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const target = walkRoutePath(scope, walkId);
    const tmp = `${target}.tmp`;
    await FileSystem.writeAsStringAsync(tmp, encoded, { encoding: FileSystem.EncodingType.UTF8 });
    await FileSystem.moveAsync({ from: tmp, to: target });
  },
  async readRoute(scope, walkId) {
    const target = walkRoutePath(scope, walkId);
    const info = await FileSystem.getInfoAsync(target);
    if (!info.exists) return null;
    return FileSystem.readAsStringAsync(target, { encoding: FileSystem.EncodingType.UTF8 });
  },
  async deleteRoute(scope, walkId) {
    const target = walkRoutePath(scope, walkId);
    await FileSystem.deleteAsync(target, { idempotent: true });
    await FileSystem.deleteAsync(`${target}.tmp`, { idempotent: true });
  },
});

export function setWalkSyncTransport(transport: WalkSyncTransport | null): void {
  store.setSyncTransport(transport);
}

export function syncWalkStore(server: WalkBackupServer): Promise<void> {
  return store.sync(server);
}

export function getWalkStoreSnapshot(): WalkStoreSnapshot {
  return store.getSnapshot();
}

export function useWalkStore(): WalkStoreSnapshot {
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getSnapshot(),
  );
}

/** Whose steps the phone's counter keeps. It knows the account alone, while a scope names the server too. */
let counterAccount: string | null = null;

export function attachWalkStore(scope: string | null, accountId: string | null = null): Promise<void> {
  counterAccount = accountId;
  return store.attach(scope);
}

export function updateWalkSettings(patch: Partial<WalkSettings>): Promise<void> {
  return store.updateSettings(patch);
}

export function saveFinishedWalk(walk: WalkRecord): Promise<void> {
  return store.saveFinishedWalk(walk);
}

export function renameWalk(id: string, title: string): Promise<void> {
  return store.renameWalk(id, title);
}

export function confirmWalk(id: string): Promise<void> {
  return store.confirmWalk(id);
}

export function deleteWalk(id: string): Promise<void> {
  return store.deleteWalk(id);
}

export function markWalkSavedToHealthConnect(id: string): Promise<void> {
  return store.markWalkSavedToHealthConnect(id);
}

export function readWalkRoute(id: string): Promise<string | null> {
  return store.readWalkRoute(id);
}

export function getWalkQueue(): WalkQueue {
  return store.getQueue();
}

/**
 * Reads per-day walk & step facts for auto-goal evaluation.
 * Missing permissions or missing day rows stay `null` (unknown) so a goal
 * is never marked failed without evidence.
 */
export async function readWalkGoalFacts(
  dateKeys: readonly string[],
): Promise<Record<string, { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null }>> {
  const accountId = counterAccount;
  if (!WalkTracker.available || !accountId) return {};
  await store.whenReady();
  const snap = store.getSnapshot();
  const status = await WalkTracker.getPermissionsStatus();
  const hcDays = status.healthConnectReadGranted ? await WalkTracker.readHealthConnectDays(30) : [];
  const sensorMap = status.activityRecognition ? WalkTracker.getSensorDailySteps(accountId) : {};

  return computeWalkGoalFacts({
    dateKeys,
    walks: snap.walks,
    dailyStepTarget: snap.settings.dailyStepTarget,
    healthConnectReadGranted: status.healthConnectReadGranted,
    activityRecognition: status.activityRecognition,
    hcDays,
    sensorMap,
  });
}
