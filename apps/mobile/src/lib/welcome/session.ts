/**
 * The walkthrough that is open now, if any. Only the account it was begun for has one on this phone, so
 * everybody else's start reads one absent key and loads nothing of it.
 */
import { useSyncExternalStore } from 'react';

import { STORAGE_KEYS, readJson, removeKeys, writeJson } from '../storage';
import { newRecord, readRecord } from './record';
import type { WelcomeRecord } from './record';

export interface OpenWelcome {
  /** What to go on with. Null when it was opened again from Profile, which keeps nothing. */
  record: WelcomeRecord | null;
  /** On its way out: the app is built up under it. */
  isLeaving: boolean;
  /** What its foot stands on, for the phone's own bar below it. */
  ground: 'stage' | 'canvas';
}

let open: OpenWelcome | null = null;
let key: string | null = null;
const listeners = new Set<() => void>();

function show(next: OpenWelcome | null) {
  if (next === open) return;
  open = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWelcome = () => useSyncExternalStore(subscribe, () => open);
/** The tabs wait for a first walkthrough: nothing of them is seen, and building them would cost it frames. */
export const useTabsHeld = () => useSyncExternalStore(subscribe, () => open !== null && open.record !== null && !open.isLeaving);
export const isWelcomeOpen = () => open !== null;

const keyOf = (accountId: string) => `${STORAGE_KEYS.welcome}:${accountId}`;

/** For an account that was made just now. Call it before the session is shown. */
export async function beginWelcome(accountId: string): Promise<void> {
  key = keyOf(accountId);
  const record = newRecord(Date.now());
  await writeJson(key, record);
  show({ record, isLeaving: false, ground: 'stage' });
}

/** Goes on with one that was left half way. Call it before the session is shown. */
export async function resumeWelcome(accountId: string): Promise<void> {
  const mine = keyOf(accountId);
  const raw = await readJson<unknown>(mine);
  const record = readRecord(raw, Date.now());
  key = mine;
  if (raw && !record) void removeKeys(mine);
  show(record && { record, isLeaving: false, ground: 'stage' });
}

/** Keeps where somebody is. */
export function keepWelcome(record: WelcomeRecord): void {
  if (key && open?.record) void writeJson(key, record);
}

/** From Profile. */
export const openWelcomeAgain = () => show({ record: null, isLeaving: false, ground: 'stage' });

/** It is over, and never comes back by itself. */
export async function leaveWelcome(): Promise<void> {
  if (!open) return;
  if (open.record && key) await removeKeys(key);
  show({ ...open, isLeaving: true, ground: 'canvas' });
}

export function standOn(ground: OpenWelcome['ground']): void {
  if (open && open.ground !== ground) show({ ...open, ground });
}

/** Off the screen: after it is over, and when its account leaves the phone, which keeps its place. */
export const closeWelcome = () => show(null);
