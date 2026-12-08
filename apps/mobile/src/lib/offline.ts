/**
 * Whether the app talks to the server or keeps everything on this phone.
 * Stored once in AsyncStorage and held in memory after the first read, so
 * `request()` can route each call without waiting on storage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { STORAGE_KEYS } from './storage';

export type AppMode = 'online' | 'offline';

let current: AppMode | null = null;
let loading: Promise<AppMode> | null = null;

/** The mode, or null until `loadAppMode` has resolved once in this JS context. */
export function appMode(): AppMode | null {
  return current;
}

/** Reads the stored mode once. The headless widget task calls it too, without the React tree. */
export function loadAppMode(): Promise<AppMode> {
  loading ??= AsyncStorage.getItem(STORAGE_KEYS.appMode).then(
    (stored) => (current ??= stored === 'offline' ? 'offline' : 'online'),
    () => (current ??= 'online'),
  );
  return loading;
}

/** Persists first, so a failed write leaves the app in the mode it was in. */
export async function setAppMode(mode: AppMode): Promise<void> {
  if (mode === 'offline') await AsyncStorage.setItem(STORAGE_KEYS.appMode, 'offline');
  else await AsyncStorage.removeItem(STORAGE_KEYS.appMode);
  current = mode;
  loading = Promise.resolve(mode);
}
