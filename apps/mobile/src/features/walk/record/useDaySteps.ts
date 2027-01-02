/** Today's steps with those of the walk being recorded, for what is left to the goal. */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { WalkTracker } from '../../../../modules/walk-tracker';
import { useAuth } from '../../../lib/auth';
import { useToday } from '../../../lib/hooks';
import { mergeDaySteps } from '../../../lib/walk/steps';
import { useWalkStore } from '../../../lib/walk/store';

/** Past any walk's last point, so only its figures are answered. */
const NO_POINTS = 1_000_000_000;

interface Counted {
  dateKey: string;
  sensor: number | null;
  health: number | null;
  /** Steps of this walk that the day's own count held when it was read. */
  ofWalk: number;
}

export function useDaySteps(liveSteps: number): number {
  const { account } = useAuth();
  const { walks } = useWalkStore();
  const today = useToday();
  const accountId = account?.id ?? null;
  const [counted, setCounted] = useState<Counted | null>(null);

  useEffect(() => {
    if (!accountId || !WalkTracker.available) return;
    let active = true;
    const read = async () => {
      const { activityRecognition, healthConnectReadGranted } = await WalkTracker.getPermissionsStatus();
      const [sensor, health] = await Promise.all([
        activityRecognition ? WalkTracker.syncSensorSteps(accountId).then((days) => days[today] ?? null, () => null) : null,
        healthConnectReadGranted ? WalkTracker.readHealthConnectDays(30).then((days) => days.find((day) => day.dateKey === today)?.steps ?? null, () => null) : null,
      ]);
      if (!active) return;
      const ofWalk = sensor === null && health === null ? 0 : WalkTracker.getActiveWalkDelta(accountId, NO_POINTS)?.steps ?? 0;
      setCounted({ dateKey: today, sensor, health, ofWalk });
    };
    void read().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read().catch(() => {});
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [accountId, today]);

  const now = counted?.dateKey === today ? counted : null;
  const day = mergeDaySteps({
    dateKey: today,
    healthConnectSteps: now?.health ?? null,
    healthConnectDistanceM: null,
    sensorSteps: now?.sensor ?? null,
    appWalks: walks.filter((walk) => walk.deletedAt === null && walk.dateKey === today),
  });
  return (day?.steps ?? 0) + Math.max(0, liveSteps - (now?.ofWalk ?? 0));
}
