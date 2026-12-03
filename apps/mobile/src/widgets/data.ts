/**
 * Loads what the widgets draw. Runs both inside the app and in the headless
 * task, so it depends only on storage and the API client.
 */
import type { UserPreferences } from '@progress-graph/core';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, api, getToken } from '../lib/api';
import type { WidgetSummaryResponse } from '../lib/api';
import { todayKey } from '../lib/format';
import type { ThemeMode } from '../lib/palette';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from '../lib/storage';

export type WidgetState = { mode: ThemeMode } & (
  | { kind: 'signedOut' }
  /** Signed in, but there is no snapshot to show yet. */
  | { kind: 'unavailable' }
  | {
      kind: 'ready';
      summary: WidgetSummaryResponse;
      /** The app's cached module toggle. */
      nutritionEnabled: boolean;
      /** True when the server couldn't be reached and this is the cached snapshot. */
      offline: boolean;
      /** True when the snapshot belongs to an earlier day. */
      outdated: boolean;
    }
);

async function readMode(): Promise<ThemeMode> {
  try {
    return (await AsyncStorage.getItem(STORAGE_KEYS.theme)) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

async function ready(mode: ThemeMode, summary: WidgetSummaryResponse, offline: boolean): Promise<WidgetState> {
  const preferences = await readJson<UserPreferences>(STORAGE_KEYS.preferences);
  return {
    mode,
    kind: 'ready',
    summary,
    offline,
    outdated: summary.dateKey !== todayKey(),
    nutritionEnabled: preferences?.nutritionEnabled ?? true,
  };
}

/** The cached snapshot, for drawing immediately while the network request runs. */
export async function loadCachedWidgetState(): Promise<WidgetState> {
  const [mode, token] = await Promise.all([readMode(), getToken()]);
  if (!token) return { mode, kind: 'signedOut' };
  const cached = await readJson<WidgetSummaryResponse>(STORAGE_KEYS.widgetCache);
  return cached ? ready(mode, cached, false) : { mode, kind: 'unavailable' };
}

export async function loadWidgetState(): Promise<WidgetState> {
  const [mode, token] = await Promise.all([readMode(), getToken()]);
  if (!token) {
    await removeKeys(STORAGE_KEYS.widgetCache);
    return { mode, kind: 'signedOut' };
  }
  try {
    const summary = await api.widgetSummary(todayKey(), 8_000);
    // Don't cache a reply that arrives after a sign-out or account switch.
    if ((await getToken()) !== token) return loadCachedWidgetState();
    await writeJson(STORAGE_KEYS.widgetCache, summary);
    return ready(mode, summary, false);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await removeKeys(STORAGE_KEYS.widgetCache);
      return { mode, kind: 'signedOut' };
    }
    const cached = await readJson<WidgetSummaryResponse>(STORAGE_KEYS.widgetCache);
    return cached ? ready(mode, cached, true) : { mode, kind: 'unavailable' };
  }
}
