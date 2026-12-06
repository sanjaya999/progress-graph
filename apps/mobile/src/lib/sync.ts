/**
 * Connects the read cache and the outbox to the device: AsyncStorage, the API
 * client, server reachability, and the screens and widgets that show the data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { scheduleWidgetRefresh } from '../widgets/refreshWidgets';
import { api, getApiUrl, onReachability } from './api';
import { cacheScope, createReadCache } from './cache';
import { syncReminders } from './notifications';
import { createOutbox, deliver } from './outbox';
import type { OutboxOp, OutboxStatus } from './outbox';
import { STORAGE_KEYS } from './storage';

export const readCache = createReadCache(AsyncStorage);

const invalidationListeners = new Set<(ops: readonly OutboxOp[]) => void>();

/** Called with the ops the server just settled; each resource checks whether they touch it. */
export function subscribeInvalidation(listener: (ops: readonly OutboxOp[]) => void): () => void {
  invalidationListeners.add(listener);
  return () => invalidationListeners.delete(listener);
}

export const outbox = createOutbox({
  storage: {
    read: () => AsyncStorage.getItem(STORAGE_KEYS.outbox),
    write: (value) => AsyncStorage.setItem(STORAGE_KEYS.outbox, value),
  },
  send: (op) => deliver(op, api),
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
    // A goal checked off today stops nagging; one un-checked starts again.
    if (ops.some((op) => op.kind === 'checkin.upsert' || op.kind === 'checkin.delete')) {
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
  if (offline === reachable) {
    offline = !reachable;
    publish();
  }
  // Any answer from the server is a cue to send what is waiting.
  if (reachable && snapshot.pending > 0) void outbox.drain();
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

/**
 * Points the cache and outbox at the signed-in account. Another account's or
 * server's cached data and unsent changes are deleted; the same account's
 * unsent changes resume.
 */
export async function attachSession(userId: string): Promise<void> {
  const apiUrl = await getApiUrl();
  await readCache.setScope(cacheScope(userId, apiUrl));
  // If the queue can't be read, each tap reports it rather than losing data.
  await outbox.attach({ userId, apiUrl }).catch(() => {});
}

/** Stops syncing and forgets cached reads. Unsent changes wait for the same account. */
export async function detachSession(): Promise<void> {
  outbox.detach();
  await readCache.setScope(null);
}
