import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';

import { leaveCall } from './callExit';
import { haptics } from './haptics';
import { loadAppMode } from './offline';
import { otaPhaseOf, otaProgressFor } from './otaProgress';
import type { OtaPhase } from './otaProgress';

const enabled = !__DEV__ && Updates.isEnabled;

export interface OtaState {
  enabled: boolean;
  phase: OtaPhase;
  /** 0–100. An estimate while downloading, since expo-updates reports no byte progress; 100 only when ready. */
  progress: number;
  error: string | null;
}

export type OtaCheckResult = 'ready' | 'upToDate' | 'unavailable' | 'error';

let inFlight: Promise<OtaCheckResult> | null = null;

/** Checks and downloads in one go. Concurrent callers share the same run; useOtaState reflects it live. */
export function checkForOtaUpdateNow(): Promise<OtaCheckResult> {
  if (!enabled) return Promise.resolve('unavailable');
  if (inFlight) return inFlight;
  inFlight = (async (): Promise<OtaCheckResult> => {
    try {
      const update = await Updates.checkForUpdateAsync();
      if (!update.isAvailable) return 'upToDate';
      const result = await Updates.fetchUpdateAsync();
      return result.isNew || result.isRollBackToEmbedded ? 'ready' : 'upToDate';
    } catch {
      return 'error';
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Offline mode makes no request it wasn't asked for; Profile's button still checks. */
async function checkAutomatically(): Promise<void> {
  if ((await loadAppMode()) === 'offline') return;
  await checkForOtaUpdateNow();
}

export function useCheckForOtaUpdates() {
  const { isChecking, isDownloading, isUpdatePending, lastCheckForUpdateTimeSinceRestart } = Updates.useUpdates();
  const checkedOnLaunch = useRef(false);

  useEffect(() => {
    if (!enabled || isChecking || isDownloading || isUpdatePending) return;

    // Offline checks fail quietly and retry the next time the app comes to the foreground.
    if (!checkedOnLaunch.current) {
      checkedOnLaunch.current = true;
      if (!lastCheckForUpdateTimeSinceRestart) void checkAutomatically();
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkAutomatically();
    });
    return () => subscription.remove();
  }, [isChecking, isDownloading, isUpdatePending, lastCheckForUpdateTimeSinceRestart]);
}

/** Shared by every mounted bar, so Overview and Profile show the same percent mid-download. */
let downloadStartedAt: number | null = null;
const PROGRESS_TICK_MS = 250;

export function useOtaState(): OtaState {
  const { isChecking, isDownloading, isUpdatePending, downloadError } = Updates.useUpdates();
  const phase: OtaPhase = enabled ? otaPhaseOf({ isChecking, isDownloading, isUpdatePending }) : 'idle';
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (phase !== 'downloading') {
      downloadStartedAt = null;
      return;
    }
    downloadStartedAt ??= Date.now();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), PROGRESS_TICK_MS);
    return () => clearInterval(timer);
  }, [phase]);

  return {
    enabled,
    phase,
    progress: otaProgressFor(phase, downloadStartedAt === null ? 0 : now - downloadStartedAt),
    error:
      enabled && downloadError && phase === 'idle'
        ? 'The update didn’t finish downloading. Check your connection and try again.'
        : null,
  };
}

export function useOtaUpdateReady() {
  return Updates.useUpdates().isUpdatePending && enabled;
}

export async function restartForOtaUpdate() {
  haptics.tap();
  // The new code would know nothing of a call that runs now.
  await leaveCall();
  try {
    await Updates.reloadAsync();
  } catch {
    Alert.alert('Couldn’t restart', 'Try restarting the app again.');
  }
}
