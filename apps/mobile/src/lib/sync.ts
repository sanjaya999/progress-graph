/**
 * Connects the read cache and the outbox to the device: AsyncStorage, the API
 * client, server reachability, and the screens and widgets that show the data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { refreshWidgets, scheduleWidgetRefresh } from '../widgets/refreshWidgets';
import { api, getApiUrl, onReachability } from './api';
import { cacheScope, createReadCache } from './cache';
import { attachGoalLinks, goalLinks } from './goalLinks';
import { syncReminders } from './notifications';
import { createOutbox, deliver } from './outbox';
import type { OutboxOp, OutboxStatus } from './outbox';
import { attachStepBoard, stepBoard } from './stepBoard';
import { STORAGE_KEYS } from './storage';
import { backUpWalks } from './walk/backup';
import { attachWalkStore } from './walk/store';

export const readCache = createReadCache(AsyncStorage);

const invalidationListeners = new Set<(ops: readonly OutboxOp[]) => void>();

/** Called with the ops the server just settled; each resource checks whether they touch it. */
export function subscribeInvalidation(listener: (ops: readonly OutboxOp[]) => void): () => void {
  invalidationListeners.add(listener);
  return () => invalidationListeners.delete(listener);
}

const reloadAllListeners = new Set<() => void>();

/** Called when an import changed the account's data wholesale, so every resource reloads. */
export function subscribeReloadAll(listener: () => void): () => void {
  reloadAllListeners.add(listener);
  return () => reloadAllListeners.delete(listener);
}

export const outbox = createOutbox({
  storage: {
    read: () => AsyncStorage.getItem(STORAGE_KEYS.outbox),
    write: (value) => AsyncStorage.setItem(STORAGE_KEYS.outbox, value),
  },
  send: async (op) => {
    if (op.kind === 'checkin.upsert' && op.autoDate) {
      // Recheck before delivery, including retries after an offline spell.
      const { checkIns } = await api.checkIns.list(op.autoDate, op.autoDate);
      const link = goalLinks().find((item) => item.goalId === op.goalId);
      if (!link || link.cleared?.includes(op.periodKey)) return;
      if (checkIns.some((row) => row.goalId === op.goalId && row.periodKey === op.periodKey)) return;
    }
    return deliver(op, api);
  },
  schedule: (delayMs, task) => {
    // In the background the next foreground drains instead.
    const timer = setTimeout(() => {
      if (AppState.currentState === 'active') task();
    }, delayMs);
    return () => clearTimeout(timer);
  },
  onSettled: (ops) => {
    invalidationListeners.forEach((listener) => listener(ops));
    // Coalesces a burst of taps into one widget redraw.
    scheduleWidgetRefresh();
    // A goal checked off today stops nagging; one un-checked starts again. A one-day goal takes its reminder along.
    if (ops.some((op) => op.kind.startsWith('checkin.') || op.kind.startsWith('task.'))) {
      syncReminders().catch(() => {});
    }
  },
});

export interface SyncStatus extends OutboxStatus {
  /** The last request could not reach the server. */
  offline: boolean;
}

let offline = false;
let snapshot: SyncStatus = { ...outbox.getStatus(), offline };
const statusListeners = new Set<() => void>();

function publish() {
  snapshot = { ...outbox.getStatus(), offline };
  statusListeners.forEach((listener) => listener());
}

outbox.subscribe(publish);

onReachability((reachable) => {
  const wasOffline = offline;
  if (offline === reachable) {
    offline = !reachable;
    publish();
  }
  // Any answer from the server is a cue to send what is waiting.
  if (reachable && snapshot.pending > 0) void outbox.drain();
  if (reachable) {
    void backUpWalks(wasOffline);
    void stepBoard.send();
  }
});

AppState.addEventListener('change', (state) => {
  if (state !== 'active') return;
  void backUpWalks();
  void stepBoard.send();
});

export function getSyncStatus(): SyncStatus {
  return snapshot;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => snapshot,
  );
}

/** Toast text for a write that has been queued: honest about when it reaches the server. */
export function savedLabel(message: string): string {
  return snapshot.offline ? `${message} · Syncs when you’re online` : message;
}

/** The read cache's scope while a session is attached, so `reloadAllData` can empty and restore it. */
let scope: string | null = null;

/**
 * Points the cache and outbox at the signed-in account. Another account's or
 * server's cached data and unsent changes are deleted; the same account's
 * unsent changes resume.
 */

export async function attachSession(userId: string): Promise<void> {
  const apiUrl = await getApiUrl();
  scope = cacheScope(userId, apiUrl);
  await Promise.all([readCache.setScope(scope), attachGoalLinks(scope), attachWalkStore(scope, userId), attachStepBoard(userId)]);
  // If the queue can't be read, each tap reports it rather than losing data.
  await outbox.attach({ userId, apiUrl }).catch(() => {});
  void backUpWalks(true);
  void stepBoard.send();
}

/** Stops syncing and forgets cached reads. Unsent changes wait for the same account. */
export async function detachSession(): Promise<void> {
  scope = null;
  outbox.detach();
  await attachGoalLinks(null);
  await attachWalkStore(null);
  await attachStepBoard(null);
  await readCache.setScope(null);
}

/**
 * After an import changed records wholesale: drops the cached reads, reloads
 * the screens, redraws the widgets and reschedules reminders from the new data.
 */
export async function reloadAllData(): Promise<void> {
  const current = scope;
  await readCache.setScope(null);
  await readCache.setScope(current);
  reloadAllListeners.forEach((listener) => listener());
  await refreshWidgets();
  await syncReminders().catch(() => {});
}
