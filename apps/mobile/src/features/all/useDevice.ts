/** What this phone itself knows for the tiles: steps, time on the screen and the vault's folder. It is read when All comes to the front, and never asks for a permission. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import { WalkTracker } from '../../../modules/walk-tracker';
import { screenFact, stepsFact, weekSteps } from '../../lib/allFacts';
import { useAuth } from '../../lib/auth';
import { stepWeek } from '../../lib/walk/view';
import { useWalkStore } from '../../lib/walk/store';
import { phoneHistory } from '../screenTime/phoneHistory';
import { useVault, vaultFolder } from '../vault/store';

/** Runs `read` whenever All comes to the front, or the app does with All on it. */
function useLook<T>(read: () => Promise<T>): T | undefined {
  const [seen, setSeen] = useState<T>();
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const look = () => void read().then((value) => active && setSeen(value), () => {});
      // After the page stands: some of this is a slow question to Android.
      const frame = requestAnimationFrame(look);
      const subscription = AppState.addEventListener('change', (state) => state === 'active' && look());
      return () => {
        active = false;
        cancelAnimationFrame(frame);
        subscription.remove();
      };
    }, [read]),
  );
  return seen;
}

/** Steps of the week, from the sources the Walk page adds up. */
export function useWeekSteps(today: string) {
  const id = useAuth().account?.id;
  const { walks, settings } = useWalkStore();
  const read = useCallback(async () => {
    const allowed = await WalkTracker.getPermissionsStatus();
    const [health, sensor] = await Promise.all([
      allowed.healthConnectReadGranted ? WalkTracker.readHealthConnectDays(7).catch(() => []) : null,
      allowed.activityRecognition && id ? WalkTracker.syncSensorSteps(id).catch(() => WalkTracker.getSensorDailySteps(id)) : null,
    ]);
    return { health: health && new Map(health.map((day) => [day.dateKey, day])), sensor, counts: allowed.healthConnectReadGranted || (allowed.activityRecognition && allowed.hasStepSensor) };
  }, [id]);
  const counted = useLook(read);
  const target = settings.dailyStepTarget;
  return useMemo(() => {
    if (!counted) return undefined;
    const week = weekSteps({ today, walks, health: counted.health, sensor: counted.sensor });
    const now = stepWeek({}, today).findIndex((day) => day.isToday);
    return { week, now, target, fact: stepsFact(week[now], target, counted.counts) };
  }, [counted, today, walks, target]);
}

/** A reading of Android's record this young is good enough for a tile. */
const FRESH_MS = 60_000;
let lastScreen: { at: number; fact: ReturnType<typeof screenFact> } | null = null;

async function readScreen() {
  // `hasAccess` only looks; the page itself asks.
  if (!ScreenTime.hasAccess()) return null;
  if (!lastScreen || Date.now() - lastScreen.at > FRESH_MS) {
    const { usage, days, now } = await phoneHistory();
    lastScreen = { at: now, fact: screenFact(usage, days, now) };
  }
  return lastScreen.fact;
}
/** Null without the phone's permission, undefined until it answers. */
export const useScreenWeek = () => useLook(readScreen);

export function useVaultFolder() {
  const folder = useLook(vaultFolder);
  const open = useVault().status === 'open';
  return folder && { ...folder, open };
}
