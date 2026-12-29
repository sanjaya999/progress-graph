/**
 * Coordinates Walk tab state: permissions, Health Connect 30-day history &
 * external walks, hardware step counter fallback, latest Nutrition body weight,
 * recovered active walk, deduplicated feed, weekly bars, streak and best efforts.
 */
import { addDays } from '@progress-graph/core';
import * as Application from 'expo-application';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import type { ActiveWalkSnapshot, NativeHealthConnectDay, NativeHealthConnectWalk, WalkPermissionsStatus } from '../../../modules/walk-tracker';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { todayKey } from '../../lib/format';
import { estimateStepCalories } from '../../lib/walk/calories';
import { bestEfforts, walkStreak } from '../../lib/walk/math';
import { realWalks } from '../../lib/walk/ride';
import { mergeDaySteps, mergeWalkFeed, nonWalkSteps } from '../../lib/walk/steps';
import { resolveWalkWeight, updateWalkSettings, useWalkStore } from '../../lib/walk/store';
import type { ExternalWalk, WalkRecord } from '../../lib/walk/types';
import { confirmActivityDisclosure, confirmLocationDisclosure } from './permissionDisclosure';

export interface WeekBar {
  dateKey: string;
  label: string;
  steps: number;
  isToday: boolean;
}

const LIVE_REFRESH_MS = 3_000;
/** Past any walk's last point, so only its figures are answered. */
const NO_POINTS = 1_000_000_000;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const EMPTY_PERMS: WalkPermissionsStatus = {
  location: 'none',
  activityRecognition: false,
  locationEnabled: false,
  batterySaver: false,
  hasStepSensor: false,
  healthConnectStatus: 'unavailable',
  healthConnectReadGranted: false,
  healthConnectWriteGranted: false,
};

/** What the phone last answered, so reopening the tab never asks for something already allowed. */
let lastPermissions = EMPTY_PERMS;

export function useWalkData() {
  const { account } = useAuth();
  const { walks: ownWalks, settings } = useWalkStore();
  const today = todayKey();
  const accountId = account?.id ?? null;

  const [loading, setLoading] = useState(lastPermissions === EMPTY_PERMS);
  const [refreshing, setRefreshing] = useState(false);
  const [permissions, setPermissions] = useState<WalkPermissionsStatus>(lastPermissions);
  const [hcDays, setHcDays] = useState<NativeHealthConnectDay[]>([]);
  const [hcWalks, setHcWalks] = useState<NativeHealthConnectWalk[]>([]);
  const [sensorSteps, setSensorSteps] = useState<Record<string, number>>(() =>
    WalkTracker.available && accountId ? WalkTracker.getSensorDailySteps(accountId) : {},
  );
  const [weightKg, setWeightKg] = useState<number | null>(settings.lastKnownWeightKg);
  const [weightLoaded, setWeightLoaded] = useState(false);
  const [activeWalk, setActiveWalk] = useState<ActiveWalkSnapshot | null>(() =>
    WalkTracker.available && accountId ? WalkTracker.getActiveWalk(accountId) : null,
  );

  const load = useCallback(async (isRefresh = false) => {
    if (!WalkTracker.available || !accountId) {
      setLoading(false);
      return;
    }
    if (isRefresh) setRefreshing(true);
    try {
      // Seed synchronous local state immediately so opening the tab never blocks on network or sensor timeout.
      setActiveWalk(WalkTracker.getActiveWalk(accountId));
      setSensorSteps(WalkTracker.getSensorDailySteps(accountId));

      const status = await WalkTracker.getPermissionsStatus();
      lastPermissions = status;
      setPermissions(status);
      setLoading(false);

      const bgTasks: Promise<void>[] = [
        api.weight
          .history('90d')
          .then((weightRes) => {
            const apiWeight = weightRes.weightLogs.length > 0 ? weightRes.weightLogs[0].weightKg : null;
            const effectiveWeight = resolveWalkWeight(apiWeight, settings.lastKnownWeightKg);
            setWeightKg(effectiveWeight);
            setWeightLoaded(true);
            if (apiWeight !== null && apiWeight !== settings.lastKnownWeightKg) {
              void updateWalkSettings({ lastKnownWeightKg: apiWeight }).catch(() => {});
            }
          })
          .catch(() => {
            setWeightLoaded(true);
          }),
      ];

      if (status.healthConnectReadGranted) {
        bgTasks.push(
          WalkTracker.readHealthConnectDays(30).then(setHcDays).catch(() => setHcDays([])),
          WalkTracker.readHealthConnectWalks(30).then(setHcWalks).catch(() => setHcWalks([])),
        );
      } else {
        setHcDays([]);
        setHcWalks([]);
      }
      if (status.activityRecognition) {
        bgTasks.push(
          WalkTracker.syncSensorSteps(accountId).then(setSensorSteps).catch(() => {}),
        );
      }
      await Promise.all(bgTasks);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [accountId, settings.lastKnownWeightKg]);

  useEffect(() => {
    void load(false);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load(false);
    });
    return () => sub.remove();
  }, [load]);

  // Refresh in-progress walk banner whenever returning to the Walk tab after finishing or discarding.
  useFocusEffect(
    useCallback(() => {
      if (WalkTracker.available && accountId) {
        setActiveWalk(WalkTracker.getActiveWalk(accountId));
      }
    }, [accountId]),
  );

  // A walk being recorded goes on counting while this page is open.
  const isLive = activeWalk?.live === true;
  useFocusEffect(
    useCallback(() => {
      if (!isLive || !accountId) return;
      const timer = setInterval(() => {
        const now = WalkTracker.getActiveWalkDelta(accountId, NO_POINTS);
        if (!now) {
          setActiveWalk(WalkTracker.getActiveWalk(accountId));
          return;
        }
        const { status, distanceM, movingMs, steps } = now;
        setActiveWalk((held) => (held?.id === now.id ? { ...held, status, distanceM, movingMs, steps } : WalkTracker.getActiveWalk(accountId)));
      }, LIVE_REFRESH_MS);
      return () => clearInterval(timer);
    }, [isLive, accountId]),
  );

  const requestLocationPermission = useCallback(async (): Promise<'fine' | 'coarse' | 'none'> => {
    if (Platform.OS !== 'android') return 'none';
    if (!(await confirmLocationDisclosure())) return 'none';
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
    ]);
    await load(false);
    if (result[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED) {
      return 'fine';
    }
    if (result[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED) {
      return 'coarse';
    }
    return 'none';
  }, [load]);

  /** `openSettings`: after two refusals Android no longer asks, and only the app's settings page helps. */
  const requestActivityPermission = useCallback(async (openSettings = false): Promise<boolean> => {
    if (Platform.OS !== 'android') return false;
    if (Number(Platform.Version) < 29) {
      await load(false);
      return true;
    }
    if (!(await confirmActivityDisclosure())) return false;
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION);
    if (openSettings && res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) WalkTracker.openAppSettings();
    await load(false);
    return res === PermissionsAndroid.RESULTS.GRANTED;
  }, [load]);

  const requestHealthConnect = useCallback(async (includeWrite = false) => {
    const res = await WalkTracker.requestHealthConnectPermissions(includeWrite);
    await load(false);
    return res;
  }, [load]);

  const externalWalks = useMemo<ExternalWalk[]>(
    () =>
      hcWalks.map((w) => ({
        externalId: w.externalId,
        title: w.title,
        sourceApp: w.sourceApp,
        startedAt: w.startedAt,
        endedAt: w.endedAt,
        dateKey: w.dateKey,
        distanceM: w.distanceM,
        steps: w.steps,
        route: w.route.map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
          timeMs: pt.timeMs,
          altitudeM: pt.altitudeM,
          segment: 0,
        })),
      })),
    [hcWalks],
  );

  const feed = useMemo<WalkRecord[]>(
    () =>
      mergeWalkFeed({
        ownWalks,
        externalWalks,
        ownPackageName: Application.applicationId,
        weightKg,
      }),
    [ownWalks, externalWalks, weightKg],
  );

  /** Map of dateKey -> merged daily steps over the last 30 days. */
  const dailyStepMap = useMemo(() => {
    const hcMap = new Map(hcDays.map((d) => [d.dateKey, d]));
    const byDate: Record<string, number> = {};
    const distByDate: Record<string, number> = {};
    for (let i = 0; i < 30; i++) {
      const key = addDays(today, -i);
      const hc = hcMap.get(key);
      const dayOwnWalks = ownWalks.filter((w) => w.deletedAt === null && w.dateKey === key);
      const merged = mergeDaySteps({
        dateKey: key,
        healthConnectSteps: permissions.healthConnectReadGranted && hc !== undefined ? hc.steps : null,
        healthConnectDistanceM: permissions.healthConnectReadGranted && hc !== undefined ? hc.distanceM : null,
        sensorSteps: permissions.activityRecognition && sensorSteps[key] !== undefined ? sensorSteps[key] : null,
        appWalks: dayOwnWalks,
      });
      if (merged) {
        byDate[key] = merged.steps;
        distByDate[key] = merged.distanceM;
      }
    }
    return { steps: byDate, distanceM: distByDate };
  }, [hcDays, ownWalks, permissions.healthConnectReadGranted, permissions.activityRecognition, sensorSteps, today]);

  const todaySummary = useMemo(() => {
    const todayWalks = realWalks(feed).filter((w) => w.dateKey === today);
    const steps = dailyStepMap.steps[today] ?? 0;
    const distanceM = dailyStepMap.distanceM[today] ?? todayWalks.reduce((s, w) => s + w.distanceM, 0);
    const movingMs = todayWalks.reduce((s, w) => s + w.movingMs, 0);
    const walkCalories = todayWalks.reduce((s, w) => s + (w.caloriesKcal ?? 0), 0);
    const extraSteps = nonWalkSteps(steps, todayWalks);
    const extraCalories = estimateStepCalories(extraSteps, weightKg);
    const caloriesKcal = weightKg !== null ? walkCalories + (extraCalories ?? 0) : null;
    return { steps, distanceM, movingMs, caloriesKcal };
  }, [dailyStepMap, feed, today, weightKg]);

  const weekBars = useMemo<WeekBar[]>(() => {
    const bars: WeekBar[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = addDays(today, -i);
      const [y, m, d] = key.split('-').map(Number);
      const dayIndex = new Date(y, m - 1, d).getDay();
      bars.push({
        dateKey: key,
        label: WEEKDAYS[dayIndex],
        steps: dailyStepMap.steps[key] ?? 0,
        isToday: i === 0,
      });
    }
    return bars;
  }, [dailyStepMap.steps, today]);

  const streak = useMemo(
    () => walkStreak(dailyStepMap.steps, settings.dailyStepTarget, today),
    [dailyStepMap.steps, settings.dailyStepTarget, today],
  );

  const efforts = useMemo(
    () => bestEfforts(feed, dailyStepMap.steps),
    [feed, dailyStepMap.steps],
  );

  return {
    available: WalkTracker.available,
    loading,
    refreshing,
    reload: () => load(true),
    permissions,
    weightKg,
    weightLoaded,
    setWeightKg,
    activeWalk,
    setActiveWalk,
    settings,
    feed,
    todaySummary,
    weekBars,
    streak,
    efforts,
    requestLocationPermission,
    requestActivityPermission,
    requestHealthConnect,
  };
}
