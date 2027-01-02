/**
 * The walk being recorded, apart from how it looks: the search for GPS before it, the recorder's
 * points and figures, pause, finish and discard. It saves before it lets go of the recorded files,
 * so a failed save never loses a walk.
 */
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, PermissionsAndroid, Platform } from 'react-native';

import { WalkTracker } from '../../../../modules/walk-tracker';
import type { ActiveWalkDelta, ActiveWalkMetaSnapshot, ActiveWalkSnapshot, WalkPermissionsStatus } from '../../../../modules/walk-tracker';
import { api } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { haptics, toast } from '../../../lib/haptics';
import { generateUuid } from '../../../lib/uuid';
import { computeWalkMetrics, createLiveElevationGain, createLiveTrack, rollingPaceSecPerKm } from '../../../lib/walk/math';
import { READY_FRESH_WINDOW_MS, READY_OFFER_NO_GPS_MS, hasWalked, isUsableReadyFix } from '../../../lib/walk/ready';
import type { ReadyFixCandidate } from '../../../lib/walk/ready';
import { catchUp, isStopped, joinPoints } from '../../../lib/walk/recorder';
import { resolveWalkWeight, updateWalkSettings, useWalkStore } from '../../../lib/walk/store';
import type { RawTrackPoint } from '../../../lib/walk/types';
import { finishWalk } from '../finishWalk';
import { countedAtStart, noteCounting } from '../stepCounting';

/** Tracks notification finish tokens already handled so each deep link triggers at most once. */
const handledFinishTokens = new Set<string>();

function exitRecordScreen(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)/walk');
}

export function useRecorder() {
  const { finish: finishParam } = useLocalSearchParams<{ finish?: string }>();
  const { account } = useAuth();
  const { settings } = useWalkStore();
  const accountId = account?.id ?? null;

  const [phase, setPhase] = useState<'ready' | 'recording'>(() => {
    if (typeof finishParam === 'string' && finishParam) return 'recording';
    if (accountId && WalkTracker.available && WalkTracker.getActiveWalk(accountId)) return 'recording';
    return 'ready';
  });
  const [readyFix, setReadyFix] = useState<{ lat: number; lng: number } | null>(null);
  const [readyPerm, setReadyPerm] = useState<WalkPermissionsStatus | null>(null);
  const [offerNoGps, setOfferNoGps] = useState(false);
  const [startedWithoutGps, setStartedWithoutGps] = useState(false);
  const [starting, setStarting] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  /** Whether this walk's steps are counted, so a 0 is shown as one. Null while that is not known. */
  const [countsSteps, setCountsSteps] = useState<boolean | null>(null);
  const showMap = settings.showMapOnRecord;
  const openedAtRef = useRef(Date.now());
  const readyFixAtRef = useRef<number | null>(null);
  const previewSubRef = useRef<{ remove: () => void } | null>(null);

  const [meta, setMeta] = useState<ActiveWalkMetaSnapshot | null>(null);
  const [points, setPoints] = useState<RawTrackPoint[]>([]);
  const pointsRef = useRef<RawTrackPoint[]>([]);
  const metaRef = useRef<ActiveWalkMetaSnapshot | null>(null);
  const [weightKg, setWeightKg] = useState<number | null>(settings.lastKnownWeightKg);
  const [finishing, setFinishing] = useState(false);
  const finishingRef = useRef(false);
  const autoPauseInitialRef = useRef(settings.autoPauseEnabled);
  const finishActionRef = useRef<() => void>(() => {});
  const initialFinishRef = useRef<string | undefined>(typeof finishParam === 'string' ? finishParam : undefined);

  const applyFullSnapshot = useCallback((snap: ActiveWalkSnapshot | null) => {
    if (!snap) return;
    const { points: pts, ...rest } = snap;
    metaRef.current = rest;
    pointsRef.current = pts;
    setMeta(rest);
    setPoints(pts);
  }, []);
  /** The figures of something that arrived, without its points. */
  const show = useCallback(({ pointsFromIndex: _from, newPoints: _new, totalPoints: _total, ...rest }: ActiveWalkDelta) => {
    metaRef.current = rest;
    setMeta(rest);
  }, []);
  const hold = useCallback((next: RawTrackPoint[]) => {
    if (next === pointsRef.current) return;
    pointsRef.current = next;
    setPoints(next);
  }, []);

  // Load latest body weight for live calorie estimate, falling back to last known per-account weight offline.
  useEffect(() => {
    api.weight
      .history('90d')
      .then(({ weightLogs }) => {
        const apiWeight = weightLogs.length > 0 ? weightLogs[0].weightKg : null;
        const effective = resolveWalkWeight(apiWeight, settings.lastKnownWeightKg);
        setWeightKg(effective);
        if (apiWeight !== null && apiWeight !== settings.lastKnownWeightKg) {
          void updateWalkSettings({ lastKnownWeightKg: apiWeight }).catch(() => {});
        }
      })
      .catch(() => {
        setWeightKg((prev) => resolveWalkWeight(prev, settings.lastKnownWeightKg));
      });
  }, [settings.lastKnownWeightKg]);

  const commitFinish = useCallback(async () => {
    if (!accountId || finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    try {
      const walk = await finishWalk(
        accountId,
        metaRef.current ? { ...metaRef.current, points: pointsRef.current } : null,
        weightKg,
      );
      if (!walk) {
        exitRecordScreen();
        return;
      }
      haptics.success();
      router.replace(`/walk/${walk.id}?saved=1`);
    } catch {
      toast('Could not save walk. Your recording is still kept — try Finish again.', { alert: true });
      finishingRef.current = false;
      setFinishing(false);
    }
  }, [accountId, weightKg]);

  const finishAndSave = useCallback(() => {
    if (!accountId || finishingRef.current) return;
    const current =
      WalkTracker.getActiveWalk(accountId) ??
      (metaRef.current ? { ...metaRef.current, points: pointsRef.current } : null);
    if (current && !hasWalked(current)) {
      WalkTracker.pauseRecording();
      Alert.alert(
        'No walk yet',
        'Discard it?',
        [
          { text: 'Keep walking', style: 'cancel', onPress: () => WalkTracker.resumeRecording() },
          { text: 'Save anyway', onPress: () => void commitFinish() },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              WalkTracker.discardActiveWalk(accountId);
              exitRecordScreen();
            },
          },
        ],
      );
      return;
    }
    void commitFinish();
  }, [accountId, commitFinish]);

  finishActionRef.current = finishAndSave;

  const stopGpsPreview = useCallback(() => {
    if (!previewSubRef.current) return;
    previewSubRef.current.remove();
    previewSubRef.current = null;
    WalkTracker.stopGpsPreview();
  }, []);

  const startGpsPreview = useCallback(() => {
    if (!WalkTracker.available || !accountId || previewSubRef.current) return;
    previewSubRef.current = WalkTracker.addGpsPreviewListener((fix) => {
      const now = Date.now();
      const candidate: ReadyFixCandidate = {
        lat: fix.lat,
        lng: fix.lng,
        accuracyM: typeof fix.accuracyM === 'number' ? fix.accuracyM : 0,
        timestampMs: typeof fix.timestampMs === 'number' ? fix.timestampMs : now,
      };
      if (isUsableReadyFix(candidate, openedAtRef.current, now)) {
        readyFixAtRef.current = now;
        setReadyFix({ lat: candidate.lat, lng: candidate.lng });
      }
    });
    WalkTracker.startGpsPreview(accountId);
  }, [accountId]);

  // In ready phase, watch for a fresh usable GPS fix (<= 35 m), pause preview in background,
  // check permissions/location-on status, and drop back to "Looking for GPS" after 15 s without a fix.
  useEffect(() => {
    if (phase !== 'ready' || !WalkTracker.available) return;
    openedAtRef.current = Date.now();
    readyFixAtRef.current = null;
    setReadyFix(null);
    setOfferNoGps(false);

    const refreshPerm = () => {
      void WalkTracker.getPermissionsStatus()
        .then((p) => setReadyPerm(p))
        .catch(() => {});
    };
    refreshPerm();
    if (AppState.currentState === 'active') {
      startGpsPreview();
    }

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshPerm();
        startGpsPreview();
      } else {
        stopGpsPreview();
      }
    });

    const staleAndPermInterval = setInterval(() => {
      refreshPerm();
      const lastAt = readyFixAtRef.current;
      if (lastAt !== null && Date.now() - lastAt > READY_FRESH_WINDOW_MS) {
        readyFixAtRef.current = null;
        setReadyFix(null);
      }
    }, 2_000);

    const offerTimer = setTimeout(() => {
      setOfferNoGps(true);
    }, READY_OFFER_NO_GPS_MS);

    return () => {
      clearTimeout(offerTimer);
      clearInterval(staleAndPermInterval);
      appSub.remove();
    };
  }, [phase, startGpsPreview, stopGpsPreview]);

  // Keep GPS preview running across the Start transition until the recorder has its first point,
  // so GPS never goes cold between pressing Start and the first recorded fix.
  useEffect(() => {
    if (phase === 'recording' && points.length > 0) {
      stopGpsPreview();
    }
  }, [phase, points.length, stopGpsPreview]);

  // Always stop GPS preview if the screen unmounts.
  useEffect(() => () => stopGpsPreview(), [stopGpsPreview]);

  const beginRecording = useCallback(
    async (withoutGps: boolean) => {
      if (!accountId || !WalkTracker.available || starting) return;
      haptics.tap();
      setStarting(true);
      try {
        const id = generateUuid();
        const started = await WalkTracker.startRecording({
          id,
          accountId,
          autoPauseEnabled: settings.autoPauseEnabled,
          notificationUrl: Linking.createURL('walk/record'),
        });
        if (!started) {
          stopGpsPreview();
          toast('Location permission is needed to record a walk', { alert: true });
          exitRecordScreen();
          return;
        }
        await noteCounting(id);
        setStartedWithoutGps(withoutGps);
        setPhase('recording');
        applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
      } finally {
        setStarting(false);
      }
    },
    [accountId, applyFullSnapshot, settings.autoPauseEnabled, starting, stopGpsPreview],
  );

  // Attach to the foreground walk recording service ONLY when in recording phase.
  useEffect(() => {
    if (phase !== 'recording' || !accountId || !WalkTracker.available) return;
    let active = true;
    WalkTracker.setForeground(true);

    (async () => {
      const existing = WalkTracker.getActiveWalk(accountId);
      const finishToken = initialFinishRef.current;

      // Opened via notification Finish deep link: never start a new recording if none exists.
      if (finishToken) {
        if (!existing || handledFinishTokens.has(finishToken)) {
          exitRecordScreen();
          return;
        }
        handledFinishTokens.add(finishToken);
        WalkTracker.pauseRecording();
        applyFullSnapshot(existing);
        finishActionRef.current();
        return;
      }

      if (existing) {
        const started = await WalkTracker.startRecording({
          id: existing.id,
          accountId,
          autoPauseEnabled: autoPauseInitialRef.current,
          notificationUrl: Linking.createURL('walk/record'),
        });
        if (!active) return;
        if (!started) {
          toast('Location permission is needed to record a walk', { alert: true });
          exitRecordScreen();
          return;
        }
        applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
      }
    })();

    const subUpdate = WalkTracker.addUpdateListener((delta) => {
      if (!delta || delta.accountId !== accountId || finishingRef.current) return;
      const joined = joinPoints(metaRef.current?.id ?? null, pointsRef.current, delta);
      if (!joined.isOther) {
        show(delta);
        if (delta.newPoints.length > 0) setStartedWithoutGps(false);
      }
      if (joined.points) hold(joined.points);
      else applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
    });

    const subAction = WalkTracker.addActionListener((action) => {
      if (action === 'finish') finishActionRef.current();
    });

    const subAppState = AppState.addEventListener('change', (state) => {
      const isFg = state === 'active';
      WalkTracker.setForeground(isFg);
      if (isFg) {
        // Fetch only new points since we backgrounded instead of re-serializing multi-hour point arrays.
        const existingId = metaRef.current?.id;
        const delta = existingId ? WalkTracker.getActiveWalkDelta(accountId, pointsRef.current.length) : null;
        const all = catchUp(existingId ?? null, pointsRef.current, delta);
        if (delta && all) {
          show(delta);
          if (delta.newPoints.length > 0) setStartedWithoutGps(false);
          hold(all);
        } else {
          applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
        }
      }
    });

    return () => {
      active = false;
      WalkTracker.setForeground(false);
      subUpdate.remove();
      subAction.remove();
      subAppState.remove();
    };
  }, [phase, accountId, applyFullSnapshot, show, hold]);

  const recordingId = meta?.id ?? null;
  useEffect(() => {
    if (!recordingId) return;
    let active = true;
    void countedAtStart(recordingId).then((counts) => {
      if (active) setCountsSteps(counts);
    });
    return () => {
      active = false;
    };
  }, [recordingId]);

  // Handle a notification Finish deep link arriving while the record screen is already open.
  useEffect(() => {
    if (!accountId || typeof finishParam !== 'string' || !finishParam) return;
    if (handledFinishTokens.has(finishParam)) return;
    const existing = WalkTracker.getActiveWalk(accountId);
    handledFinishTokens.add(finishParam);
    if (!existing) {
      exitRecordScreen();
      return;
    }
    WalkTracker.pauseRecording();
    applyFullSnapshot(existing);
    finishActionRef.current();
  }, [finishParam, accountId, applyFullSnapshot]);

  // Recalculate cleaned track and bounded incremental elevation gain ONLY when points are added,
  // so live calories include climbing and match saved calories with O(1) per-fix work.
  const [liveTrack] = useState(createLiveTrack);
  const [liveElevationGain] = useState(createLiveElevationGain);
  const cleanedPoints = useMemo(() => liveTrack(points), [liveTrack, points]);
  const liveElevationGainM = useMemo(() => liveElevationGain(cleanedPoints), [liveElevationGain, cleanedPoints]);
  const currentPace = useMemo(() => rollingPaceSecPerKm(cleanedPoints, 20), [cleanedPoints]);

  const liveStats = useMemo(() => {
    const metrics = computeWalkMetrics({
      cleanedPoints: [],
      serviceDistanceM: meta?.distanceM ?? 0,
      serviceMovingMs: meta?.movingMs ?? 0,
      elevationGainM: liveElevationGainM,
      steps: meta?.steps ?? 0,
      weightKg,
      startedAt: meta?.startedAt ?? Date.now(),
      endedAt: Date.now(),
    });
    return {
      distanceM: metrics.distanceM,
      movingMs: metrics.movingMs,
      avgPace: metrics.avgPaceSecPerKm,
      currentPace,
      steps: metrics.steps,
      caloriesKcal: metrics.caloriesKcal,
    };
  }, [currentPace, liveElevationGainM, meta?.distanceM, meta?.movingMs, meta?.steps, meta?.startedAt, weightKg]);

  const currentCoord = useMemo(() => {
    if (phase === 'ready') return readyFix;
    if (points.length === 0) return readyFix;
    const last = points[points.length - 1];
    return { lat: last.lat, lng: last.lng };
  }, [phase, points, readyFix]);

  const isReady = phase === 'ready';
  const isPaused = isStopped(meta?.status);

  const handleTogglePause = () => {
    haptics.tap();
    if (isPaused) WalkTracker.resumeRecording();
    else WalkTracker.pauseRecording();
  };

  const handleToggleAutoPause = (on: boolean) => {
    void updateWalkSettings({ autoPauseEnabled: on }).catch(() => {});
    if (!isReady) WalkTracker.setAutoPause(on);
  };

  const handleToggleMap = () => {
    haptics.tap();
    const next = !showMap;
    if (!next) setMapUnavailable(false);
    void updateWalkSettings({ showMapOnRecord: next }).catch(() => {});
  };

  const handleDiscard = () => {
    if (!accountId) return;
    Alert.alert('Discard this walk?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          WalkTracker.discardActiveWalk(accountId);
          exitRecordScreen();
        },
      },
    ]);
  };

  const handleRegrantLocation = async () => {
    if (Platform.OS !== 'android') return;
    const res = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
    ]);
    const granted =
      res[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED ||
      res[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED;
    if (granted) WalkTracker.resumeRecording();
    else WalkTracker.openAppSettings();
  };

  const handleAllowSteps = async () => {
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION);
    // Android no longer asks after two refusals; only the settings page helps then.
    if (res === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) WalkTracker.openAppSettings();
    void WalkTracker.getPermissionsStatus().then(setReadyPerm).catch(() => {});
  };

  return {
    isReady,
    isPaused,
    meta,
    /** Smoothed, for the map. */
    route: cleanedPoints,
    hasPoints: points.length > 0,
    current: currentCoord,
    figures: liveStats,
    countsSteps,
    permissions: readyPerm,
    hasFix: readyFix !== null,
    offersNoGps: offerNoGps && !readyFix,
    startedWithoutGps,
    starting,
    finishing,
    /** Nobody has walked yet, so it was a start by mistake. */
    canDiscard: !isReady && meta !== null && !hasWalked(meta),
    autoPause: meta?.autoPauseEnabled ?? settings.autoPauseEnabled,
    showMap,
    mapUnavailable,
    setMapUnavailable,
    leave: exitRecordScreen,
    start: (withoutGps: boolean) => void beginRecording(withoutGps),
    togglePause: handleTogglePause,
    setAutoPause: handleToggleAutoPause,
    toggleMap: handleToggleMap,
    discard: handleDiscard,
    finish: finishAndSave,
    allowLocation: () => void handleRegrantLocation(),
    allowSteps: () => void handleAllowSteps(),
  };
}

export type Recorder = ReturnType<typeof useRecorder>;
