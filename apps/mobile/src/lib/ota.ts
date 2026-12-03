import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';

const enabled = !__DEV__ && Updates.isEnabled;

export function useCheckForOtaUpdates() {
  const { isChecking, isDownloading, isUpdatePending, lastCheckForUpdateTimeSinceRestart } = Updates.useUpdates();
  const inFlight = useRef(false);
  const checkedOnLaunch = useRef(false);

  useEffect(() => {
    if (!enabled || isChecking || isDownloading || isUpdatePending) return;

    async function check() {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const update = await Updates.checkForUpdateAsync();
        if (update.isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        // Offline checks can retry the next time the app comes to the foreground.
      } finally {
        inFlight.current = false;
      }
    }

    if (!checkedOnLaunch.current) {
      checkedOnLaunch.current = true;
      if (!lastCheckForUpdateTimeSinceRestart) void check();
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => subscription.remove();
  }, [isChecking, isDownloading, isUpdatePending, lastCheckForUpdateTimeSinceRestart]);
}

export function useOtaUpdateReady() {
  return Updates.useUpdates().isUpdatePending && enabled;
}

export async function restartForOtaUpdate() {
  try {
    await Updates.reloadAsync();
  } catch {
    Alert.alert('Couldn’t restart', 'Try restarting the app again.');
  }
}
