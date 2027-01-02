/** The body the app draws, for the muscle map and the water tank. Kept on this phone; every screen shows the same one. */
import { useSyncExternalStore } from 'react';

import type { BodyName } from './body';
import { STORAGE_KEYS, readJson, writeJson } from './storage';

let chosen: BodyName = 'man';
let loaded = false;
const listeners = new Set<() => void>();

function choose(next: BodyName) {
  loaded = true;
  if (next === chosen) return;
  chosen = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!loaded) {
    readJson<BodyName>(STORAGE_KEYS.body).then((stored) => {
      // A choice made while it loaded stands.
      if (!loaded) choose(stored === 'woman' ? 'woman' : 'man');
    });
  }
  return () => void listeners.delete(listener);
}

export function setBody(next: BodyName) {
  choose(next);
  void writeJson(STORAGE_KEYS.body, next);
}

export const useBody = () => useSyncExternalStore(subscribe, () => chosen);
