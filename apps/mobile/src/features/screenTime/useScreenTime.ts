/**
 * Loads the phone's usage record once and keeps it fresh: on open, and each time
 * the app comes back to the foreground (as it does after granting Usage access).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import type { NativeAppInfo } from '../../../modules/screen-time';
import type { DaySummary, Usage } from '../../lib/screenTime';
import type { Nights } from '../../lib/sleep';
import { phoneHistory } from './phoneHistory';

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
      nights: Nights;
      recheckAt: number | null;
      /** Every finished day kept on the phone, older than Android's record included. */
      history: Record<string, DaySummary>;
    };

/** Labels and icons survive reopening the screen; converting icons is the slow part. */
const appCache = new Map<string, NativeAppInfo>();

async function load(): Promise<ScreenTimeState> {
  if (!ScreenTime.available) return { status: 'unavailable' };
  if (!ScreenTime.hasAccess()) return { status: 'noAccess' };
  const { usage, now, history, nights, recheckAt } = await phoneHistory();
  const missing = [...new Set(usage.visits.map((visit) => visit.app))].filter((app) => !appCache.has(app));
  const fetched = await ScreenTime.apps(missing);
  for (const [app, info] of Object.entries(fetched)) appCache.set(app, info);
  return { status: 'ready', usage, apps: Object.fromEntries(appCache), now, history, nights, recheckAt };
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

  const recheckAt = state.status === 'ready' ? state.recheckAt : null;
  useEffect(() => {
    if (!recheckAt) return;
    const timer = setTimeout(() => {
      if (AppState.currentState === 'active') reload();
    }, Math.max(0, recheckAt - Date.now()));
    return () => clearTimeout(timer);
  }, [recheckAt, reload]);

  return { state, reload };
}

export function appLabel(apps: Record<string, NativeAppInfo>, app: string): string {
  return apps[app]?.label ?? app;
}
