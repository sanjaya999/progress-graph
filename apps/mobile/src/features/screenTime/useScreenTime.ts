/**
 * Loads the phone's usage record once and keeps it fresh: on open, and each time
 * the app comes back to the foreground (as it does after granting Usage access).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import type { NativeAppInfo } from '../../../modules/screen-time';
import { buildUsage, dayRange, dayRanges, dayStats, rememberDays } from '../../lib/screenTime';
import type { DaySummary, Usage } from '../../lib/screenTime';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

/** Android keeps about a week of events; ask for a little more and let `since` say what exists. */
export const WINDOW_DAYS = 10;
/** Read from before the window so a visit already running at its first midnight has a start. */
const LOOKBACK_MS = 6 * 60 * 60 * 1000;

export type ScreenTimeState =
  | { status: 'unavailable' }
  | { status: 'noAccess' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      usage: Usage;
      apps: Record<string, NativeAppInfo>;
      now: number;
      /** Every finished day kept on the phone, older than Android's record included. */
      history: Record<string, DaySummary>;
    };

/** Labels and icons survive reopening the screen; converting icons is the slow part. */
const appCache = new Map<string, NativeAppInfo>();

async function load(): Promise<ScreenTimeState> {
  if (!ScreenTime.available) return { status: 'unavailable' };
  if (!ScreenTime.hasAccess()) return { status: 'noAccess' };
  const now = Date.now();
  const first = new Date();
  first.setDate(first.getDate() - (WINDOW_DAYS - 1));
  const raw = await ScreenTime.events(dayRange(first).start - LOOKBACK_MS, now);
  const usage = buildUsage(raw, { now, hidden: new Set(ScreenTime.hiddenPackages()) });
  const missing = [...new Set(usage.visits.map((visit) => visit.app))].filter((app) => !appCache.has(app));
  const fetched = await ScreenTime.apps(missing);
  for (const [app, info] of Object.entries(fetched)) appCache.set(app, info);
  const kept = (await readJson<Record<string, DaySummary>>(STORAGE_KEYS.screenTimeDays)) ?? {};
  const days = dayRanges(new Date(now), WINDOW_DAYS).map((range) => dayStats(usage, range));
  const history = rememberDays(kept, days, now);
  await writeJson(STORAGE_KEYS.screenTimeDays, history);
  return { status: 'ready', usage, apps: Object.fromEntries(appCache), now, history };
}

export function useScreenTime(): { state: ScreenTimeState; reload: () => void } {
  const [state, setState] = useState<ScreenTimeState>({ status: 'loading' });
  const latest = useRef(0);

  const reload = useCallback(() => {
    const request = ++latest.current;
    load()
      .catch((error: unknown): ScreenTimeState => ({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not read screen time.',
      }))
      .then((next) => {
        // A slower earlier read never replaces a newer one.
        if (request === latest.current) setState(next);
      });
  }, []);

  useEffect(() => {
    reload();
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') reload();
    });
    return () => subscription.remove();
  }, [reload]);

  return { state, reload };
}

export function appLabel(apps: Record<string, NativeAppInfo>, app: string): string {
  return apps[app]?.label ?? app;
}
