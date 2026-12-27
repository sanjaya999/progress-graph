/**
 * Full-screen live GPS walk recording screen.
 * - Live OpenFreeMap route + current position dot + visible attribution.
 * - Large moving time, distance, current & average pace, steps and est. calories.
 * - Pause, Resume, Auto-pause toggle, Hold-to-Finish (120Hz Animated.spring),
 *   and Discard with confirmation.
 * - Handles weak GPS, location off, approximate-only permission, mid-walk
 *   permission loss, and battery saver.
 * - Receives incremental point deltas while foregrounded (nothing in background),
 *   recalculates the track only when points are added, and saves before clearing
 *   native in-progress files so a failed save never loses a walk.
 */
import { LocationManager } from '@maplibre/maplibre-react-native';
import type { Location as MapLibreLocation } from '@maplibre/maplibre-react-native';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeft,
  BatteryLow,
  Check,
  Download,
  EyeOff,
  Footprints,
  Map as MapIcon,
  MapPinOff,
  Pause,
  Play,
  SignalLow,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WalkTracker } from '../../modules/walk-tracker';
import type { ActiveWalkMetaSnapshot, ActiveWalkSnapshot, WalkPermissionsStatus } from '../../modules/walk-tracker';
import { Button, Divider, IconButton, Row, T, Toggle } from '../../src/components/ui';
import { finishWalk } from '../../src/features/walk/finishWalk';
import { WalkMap } from '../../src/features/walk/WalkMap';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { haptics, toast } from '../../src/lib/haptics';
import { useTheme } from '../../src/lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../../src/lib/tokens';
import { generateUuid } from '../../src/lib/uuid';
import {
  computeWalkMetrics,
  createLiveElevationGain,
  createLiveTrack,
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatWalkClock,
  formatWalkSteps,
  rollingPaceSecPerKm,
} from '../../src/lib/walk/math';
import {
  READY_FRESH_WINDOW_MS,
  READY_OFFER_NO_GPS_MS,
  isAccurateReadyCoords,
  isDifferentReadyFix,
  isUsableReadyFix,
} from '../../src/lib/walk/ready';
import type { ReadyFixCandidate } from '../../src/lib/walk/ready';
import { resolveWalkWeight, updateWalkSettings, useWalkStore } from '../../src/lib/walk/store';
import type { RawTrackPoint } from '../../src/lib/walk/types';

const HOLD_FINISH_MS = 1200;
const SPRING_CONFIG = { stiffness: 260, damping: 2 * Math.sqrt(260), mass: 1, useNativeDriver: true };
/** Tracks notification finish tokens already handled so each deep link triggers at most once. */
const handledFinishTokens = new Set<string>();

function exitRecordScreen(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)/walk');
}

export default function WalkRecordScreen() {
  const { finish: finishParam } = useLocalSearchParams<{ finish?: string }>();
  const { account } = useAuth();
  const { colors, surfaces } = useTheme();
  const { settings } = useWalkStore();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const isLandscape = width > height;
  const isCompact = height < 680;
  const isLargeText = fontScale >= 1.5;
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
  const showMap = settings.showMapOnRecord;
  const openedAtRef = useRef(Date.now());
  const readyFixAtRef = useRef<number | null>(null);
  const baselineFixRef = useRef<ReadyFixCandidate | null>(null);
  const baselineSettledRef = useRef(false);
  const lastAcceptedFixRef = useRef<ReadyFixCandidate | null>(null);
  const attachingPreviewRef = useRef(false);
  const previewListenerRef = useRef<((loc: MapLibreLocation) => void) | null>(null);
  const previewNativeSubRef = useRef<{ remove: () => void } | null>(null);
  const previewPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [meta, setMeta] = useState<ActiveWalkMetaSnapshot | null>(null);
  const [points, setPoints] = useState<RawTrackPoint[]>([]);
  const pointsRef = useRef<RawTrackPoint[]>([]);
  const metaRef = useRef<ActiveWalkMetaSnapshot | null>(null);
  const [weightKg, setWeightKg] = useState<number | null>(settings.lastKnownWeightKg);
  const [finishing, setFinishing] = useState(false);
  const [holding, setHolding] = useState(false);
  const holdAnim = useRef(new Animated.Value(0)).current;
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
      router.replace(`/walk/${walk.id}`);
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
    if (current && (current.distanceM < 30 || current.movingMs < 60_000)) {
      WalkTracker.pauseRecording();
      Alert.alert(
        'Walk is very short',
        'Less than a minute or 30 m was recorded. Discard it instead?',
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
    if (previewPollRef.current) {
      clearInterval(previewPollRef.current);
      previewPollRef.current = null;
    }
    if (previewNativeSubRef.current) {
      previewNativeSubRef.current.remove();
      previewNativeSubRef.current = null;
      WalkTracker.stopGpsPreview();
    }
    const listener = previewListenerRef.current;
    if (listener) {
      previewListenerRef.current = null;
      try {
        LocationManager.removeListener(listener);
      } catch {
        // Ignore if native location engine already stopped.
      }
    }
  }, []);

  const handleReadyLocation = useCallback(
    (loc: MapLibreLocation | null | undefined, source: 'live' | 'poll' | 'baseline') => {
      if (!loc?.coords) return;
      const now = Date.now();
      const candidate: ReadyFixCandidate = {
        lat: loc.coords.latitude,
        lng: loc.coords.longitude,
        accuracyM: typeof loc.coords.accuracy === 'number' ? loc.coords.accuracy : null,
        timestampMs: typeof loc.timestamp === 'number' ? loc.timestamp : null,
      };
      if (source === 'baseline') {
        baselineFixRef.current = candidate;
        if (isUsableReadyFix(candidate, openedAtRef.current, now)) {
          lastAcceptedFixRef.current = candidate;
          readyFixAtRef.current = now;
          setReadyFix({ lat: candidate.lat, lng: candidate.lng });
        }
        return;
      }
      if (!isAccurateReadyCoords(candidate)) return;

      // Ignore synchronous cached replay inside LocationManager.addListener unless genuinely fresh.
      if (source === 'live' && attachingPreviewRef.current) {
        baselineFixRef.current = candidate;
        if (isUsableReadyFix(candidate, openedAtRef.current, now)) {
          lastAcceptedFixRef.current = candidate;
          readyFixAtRef.current = now;
          setReadyFix({ lat: candidate.lat, lng: candidate.lng });
        }
        return;
      }

      if (source === 'live') {
        // Asynchronous live callback from the OS GPS provider: fresh right now.
        lastAcceptedFixRef.current = candidate;
        readyFixAtRef.current = now;
        setReadyFix({ lat: candidate.lat, lng: candidate.lng });
        return;
      }

      // Polled getLastKnownLocation: accept if timestamp is fresh OR if the fix appeared/changed after screen open.
      const freshByTime = isUsableReadyFix(candidate, openedAtRef.current, now);
      const reference = lastAcceptedFixRef.current ?? baselineFixRef.current;
      const changed = isDifferentReadyFix(reference, candidate);
      if (freshByTime || (baselineSettledRef.current && changed)) {
        lastAcceptedFixRef.current = candidate;
        readyFixAtRef.current = now;
        setReadyFix({ lat: candidate.lat, lng: candidate.lng });
      }
    },
    [],
  );

  const startGpsPreview = useCallback(() => {
    if (!WalkTracker.available || previewListenerRef.current || previewNativeSubRef.current) return;
    if (WalkTracker.hasNativeGpsPreview) {
      previewNativeSubRef.current = WalkTracker.addGpsPreviewListener((fix) => {
        const now = Date.now();
        const candidate: ReadyFixCandidate = {
          lat: fix.lat,
          lng: fix.lng,
          accuracyM: typeof fix.accuracyM === 'number' ? fix.accuracyM : 0,
          timestampMs: typeof fix.timestampMs === 'number' ? fix.timestampMs : now,
        };
        if (isUsableReadyFix(candidate, openedAtRef.current, now)) {
          lastAcceptedFixRef.current = candidate;
          readyFixAtRef.current = now;
          setReadyFix({ lat: candidate.lat, lng: candidate.lng });
        }
      });
      WalkTracker.startGpsPreview();
      return;
    }

    const onLocation = (loc: MapLibreLocation) => handleReadyLocation(loc, 'live');
    previewListenerRef.current = onLocation;
    try {
      LocationManager.start(0);
      attachingPreviewRef.current = true;
      LocationManager.addListener(onLocation);
    } catch {
      // If location preview fails to attach, "Start without GPS" becomes available after 15 s.
    } finally {
      attachingPreviewRef.current = false;
    }
    // Poll native getLastKnownLocation as a backup in case MapLibre's event emitter drops updates on Android.
    const mlrnLoc = NativeModules.MLRNLocationModule as
      | { getLastKnownLocation?: () => Promise<MapLibreLocation | null> }
      | undefined;
    if (mlrnLoc?.getLastKnownLocation) {
      baselineSettledRef.current = false;
      void mlrnLoc
        .getLastKnownLocation()
        .then((loc) => {
          if (loc) handleReadyLocation(loc, 'baseline');
        })
        .catch(() => {})
        .finally(() => {
          baselineSettledRef.current = true;
        });
      previewPollRef.current = setInterval(() => {
        void mlrnLoc
          .getLastKnownLocation?.()
          .then((loc) => handleReadyLocation(loc, 'poll'))
          .catch(() => {});
      }, 1_000);
    }
  }, [handleReadyLocation]);

  // In ready phase, watch for a fresh usable GPS fix (<= 35 m), pause preview in background,
  // check permissions/location-on status, and drop back to "Finding GPS…" after 15 s without a fix.
  useEffect(() => {
    if (phase !== 'ready' || !WalkTracker.available) return;
    openedAtRef.current = Date.now();
    readyFixAtRef.current = null;
    baselineFixRef.current = null;
    baselineSettledRef.current = false;
    lastAcceptedFixRef.current = null;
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
        const started = await WalkTracker.startRecording({
          id: generateUuid(),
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
      const { pointsFromIndex, newPoints, totalPoints, ...rest } = delta;
      const prevMeta = metaRef.current;
      if (prevMeta && prevMeta.id !== rest.id) {
        applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
        return;
      }
      metaRef.current = rest;
      setMeta(rest);

      if (newPoints.length > 0) {
        setStartedWithoutGps(false);
        if (pointsFromIndex === pointsRef.current.length) {
          const nextPts = [...pointsRef.current, ...newPoints];
          pointsRef.current = nextPts;
          setPoints(nextPts);
        } else if (totalPoints !== pointsRef.current.length) {
          applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
        }
      } else if (totalPoints !== pointsRef.current.length) {
        applyFullSnapshot(WalkTracker.getActiveWalk(accountId));
      }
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
        if (delta && delta.id === existingId && delta.pointsFromIndex === pointsRef.current.length) {
          const { pointsFromIndex: _from, newPoints, totalPoints: _total, ...rest } = delta;
          metaRef.current = rest;
          setMeta(rest);
          if (newPoints.length > 0) {
            setStartedWithoutGps(false);
            const nextPts = [...pointsRef.current, ...newPoints];
            pointsRef.current = nextPts;
            setPoints(nextPts);
          }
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
  }, [phase, accountId, applyFullSnapshot]);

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
  const isPaused = meta?.status === 'paused' || meta?.status === 'auto_paused';
  const statusLabel = isReady
    ? readyFix
      ? 'GPS ready'
      : 'Finding GPS…'
    : meta?.status === 'auto_paused'
      ? 'Auto-paused'
      : meta?.status === 'paused'
        ? 'Paused'
        : meta?.status === 'permission_lost'
          ? 'Permission needed'
          : 'Recording';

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
    Alert.alert('Discard this walk?', 'All recorded GPS points and stats for this walk will be deleted.', [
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

  const handleHoldStart = () => {
    if (finishing) return;
    haptics.tap();
    setHolding(true);
    Animated.spring(holdAnim, { toValue: 1, ...SPRING_CONFIG }).start();
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      void finishAndSave();
    }, HOLD_FINISH_MS);
  };

  const handleHoldCancel = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    setHolding(false);
    Animated.spring(holdAnim, { toValue: 0, ...SPRING_CONFIG }).start();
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

  const topControlsAndBanners = (
    <View
      style={
        showMap
          ? {
              position: 'absolute',
              top: insets.top + SPACE.sm,
              left: GUTTER,
              right: GUTTER,
              gap: SPACE.xs,
            }
          : {
              paddingTop: insets.top + SPACE.sm,
              paddingHorizontal: GUTTER,
              paddingBottom: SPACE.xs,
              gap: SPACE.xs,
            }
      }
    >
      <Row style={{ justifyContent: 'space-between', gap: SPACE.sm }}>
        <IconButton icon={ArrowLeft} label="Back to Walk" onPress={exitRecordScreen} />
        <View
          accessible
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Walk status: ${statusLabel}`}
          style={{
            paddingHorizontal: SPACE.md,
            paddingVertical: 6,
            borderRadius: RADIUS.pill,
            backgroundColor: surfaces.raised,
            borderWidth: HAIRLINE,
            borderColor: colors.hairline,
            flexShrink: 1,
          }}
        >
          <T
            variant="caption"
            color={isReady ? (readyFix ? colors.done : colors.ink2) : isPaused ? colors.semi : colors.done}
            numberOfLines={1}
            style={{ fontWeight: '700' }}
          >
            {statusLabel}
          </T>
        </View>
        <Row style={{ gap: SPACE.xs }}>
          <IconButton
            icon={showMap ? EyeOff : MapIcon}
            label={showMap ? 'Hide map' : 'Show map'}
            onPress={handleToggleMap}
          />
          {!isReady ? (
            <IconButton icon={Trash2} label="Discard walk" color={colors.miss} onPress={handleDiscard} />
          ) : null}
        </Row>
      </Row>

      {/* Status banners for location off, missing/approximate permission, weak GPS, battery saver */}
      {(isReady && readyPerm && !readyPerm.locationEnabled) || (!isReady && meta && !meta.locationEnabled) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Location is off. Tap to turn it on."
          onPress={WalkTracker.openLocationSettings}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
        >
          <MapPinOff size={15} color={colors.miss} />
          <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
            Location is off. Tap to turn it on.
          </T>
        </Pressable>
      ) : null}

      {isReady && readyPerm?.location === 'none' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Location permission is off. Tap to allow."
          onPress={handleRegrantLocation}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
        >
          <AlertTriangle size={15} color={colors.miss} />
          <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
            Location permission is off. Tap to allow.
          </T>
        </Pressable>
      ) : null}

      {isReady && readyPerm && readyPerm.location !== 'none' && readyPerm.hasStepSensor && !readyPerm.activityRecognition ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Step counter is off. Tap to allow."
          onPress={() => void handleAllowSteps()}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.semi }]}
        >
          <Footprints size={15} color={colors.semi} />
          <T variant="caption" color={colors.semi} style={{ flex: 1, fontWeight: '600' }}>
            Step counter is off. Tap to allow.
          </T>
        </Pressable>
      ) : null}

      {meta?.status === 'permission_lost' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Location permission removed. Tap to allow again."
          onPress={handleRegrantLocation}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
        >
          <AlertTriangle size={15} color={colors.miss} />
          <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
            Location permission removed. Tap to allow again.
          </T>
        </Pressable>
      ) : null}

      {(isReady && readyPerm?.location === 'coarse') || meta?.approximateOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Approximate location only. Tap for precise."
          onPress={WalkTracker.openAppSettings}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.semi }]}
        >
          <AlertTriangle size={15} color={colors.semi} />
          <T variant="caption" color={colors.semi} style={{ flex: 1 }}>
            Approximate location only. Tap for precise.
          </T>
        </Pressable>
      ) : null}

      {!isReady && startedWithoutGps && points.length === 0 ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel="No route yet"
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <SignalLow size={15} color={colors.semi} />
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            No route yet
          </T>
        </View>
      ) : !isReady && meta && meta.locationEnabled && meta.gpsQuality !== 'good' ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={meta.gpsQuality === 'none' ? 'Waiting for GPS signal' : 'Weak GPS signal'}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <SignalLow size={15} color={colors.semi} />
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            {meta.gpsQuality === 'none' ? 'Waiting for GPS signal' : 'Weak GPS signal'}
          </T>
        </View>
      ) : null}

      {meta?.batterySaver ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel="Battery saver is on; GPS may be slower."
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <BatteryLow size={15} color={colors.ink2} />
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            Battery saver is on; GPS may be slower.
          </T>
        </View>
      ) : null}

      {meta?.backgroundRestricted ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Background use is restricted. Tap to allow in settings."
          onPress={WalkTracker.openAppSettings}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.semi }]}
        >
          <AlertTriangle size={15} color={colors.semi} />
          <T variant="caption" color={colors.semi} style={{ flex: 1, fontWeight: '600' }}>
            Background use is restricted. Tap to allow in settings.
          </T>
        </Pressable>
      ) : null}

      {meta?.usingGpsFallback ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel="No Play services; using phone GPS."
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <SignalLow size={15} color={colors.ink2} />
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            No Play services; using phone GPS.
          </T>
        </View>
      ) : null}

      {meta?.storageFull ? (
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel="Storage is full. Free space to save."
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
        >
          <AlertTriangle size={15} color={colors.miss} />
          <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
            Storage is full. Free space to save.
          </T>
        </View>
      ) : null}

      {showMap && mapUnavailable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Map unavailable offline. Tap for Offline maps."
          onPress={() => router.push('/walk/offline-maps')}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <Download size={15} color={colors.ink2} />
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            Map offline. Tap to manage Offline maps.
          </T>
        </Pressable>
      ) : null}

      {showMap && !settings.mapNoticeSeen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Map from OpenFreeMap. Tap to dismiss."
          onPress={() => void updateWalkSettings({ mapNoticeSeen: true }).catch(() => {})}
          style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
        >
          <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
            Map from OpenFreeMap. Tap to dismiss.
          </T>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: showMap && isLandscape ? 'row' : 'column', backgroundColor: surfaces.canvas }}>
      {/* Live full-screen map (unmounted completely when map is toggled off) */}
      {showMap ? (
        <View style={{ flex: 1, minHeight: isLandscape ? undefined : 150, position: 'relative' }}>
          <WalkMap
            points={cleanedPoints}
            current={currentCoord}
            followCurrent={!finishing}
            showWaitingLabel={false}
            onMapUnavailable={setMapUnavailable}
            style={StyleSheet.absoluteFill}
          />
          {topControlsAndBanners}
        </View>
      ) : (
        topControlsAndBanners
      )}

      {/* Live metrics & controls panel (gets full room when map is off) */}
      <View
        style={{
          backgroundColor: surfaces.canvas,
          ...(!showMap
            ? { flex: 1 }
            : isLandscape
              ? {
                  width: Math.min(340, Math.round(width * 0.5)),
                  borderLeftWidth: HAIRLINE,
                  borderLeftColor: colors.hairline,
                  paddingTop: Math.max(SPACE.sm, insets.top),
                }
              : {
                  maxHeight: Math.round(height * (isLargeText ? 0.72 : 0.62)),
                  borderTopWidth: HAIRLINE,
                  borderTopColor: colors.hairline,
                }),
        }}
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: GUTTER,
            paddingTop: isCompact ? SPACE.sm : SPACE.md,
            paddingBottom: SPACE.sm,
            gap: isCompact ? SPACE.sm : SPACE.md,
          }}
        >
          {/* Hero time & distance — stacks vertically at large font scale so nothing clips */}
          {isLargeText ? (
            <View style={{ gap: SPACE.xs }}>
              <View accessible accessibilityLabel={`Time: ${formatWalkClock(liveStats.movingMs)}`}>
                <T variant="caption">Time</T>
                <T variant="title">{formatWalkClock(liveStats.movingMs)}</T>
              </View>
              <View accessible accessibilityLabel={`Distance: ${formatDistanceKm(liveStats.distanceM)}`}>
                <T variant="caption">Distance</T>
                <T variant="title">{formatDistanceKm(liveStats.distanceM)}</T>
              </View>
            </View>
          ) : (
            <Row style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: SPACE.md }}>
              <View accessible accessibilityLabel={`Time: ${formatWalkClock(liveStats.movingMs)}`} style={{ flexShrink: 1 }}>
                <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                  Time
                </T>
                <T variant="hero" numberOfLines={1} adjustsFontSizeToFit>
                  {formatWalkClock(liveStats.movingMs)}
                </T>
              </View>
              <View
                accessible
                accessibilityLabel={`Distance: ${formatDistanceKm(liveStats.distanceM)}`}
                style={{ alignItems: 'flex-end', flexShrink: 1 }}
              >
                <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                  Distance
                </T>
                <T variant="title" numberOfLines={1} adjustsFontSizeToFit>
                  {formatDistanceKm(liveStats.distanceM)}
                </T>
              </View>
            </Row>
          )}

          <Divider />

          {/* Secondary metrics — stacks cleanly into key-value rows at fontScale >= 1.5 */}
          {isLargeText ? (
            <View style={{ gap: SPACE.xs }}>
              {[
                { label: 'Pace', value: formatPace(liveStats.currentPace) },
                { label: 'Avg pace', value: formatPace(liveStats.avgPace) },
                { label: 'Steps', value: formatWalkSteps(liveStats.steps, liveStats.distanceM) },
                { label: 'Est. calories', value: formatCaloriesEstimate(liveStats.caloriesKcal) },
              ].map((stat) => (
                <View
                  key={stat.label}
                  accessible
                  accessibilityLabel={`${stat.label}: ${stat.value}`}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.xs }}
                >
                  <T variant="caption">{stat.label}</T>
                  <T variant="strong">{stat.value}</T>
                </View>
              ))}
            </View>
          ) : (
            <View style={{ gap: isCompact ? SPACE.xs : SPACE.sm }}>
              <Row>
                {[
                  { label: 'Pace', value: formatPace(liveStats.currentPace) },
                  { label: 'Avg pace', value: formatPace(liveStats.avgPace) },
                ].map((stat, idx) => (
                  <View
                    key={stat.label}
                    accessible
                    accessibilityLabel={`${stat.label}: ${stat.value}`}
                    style={[
                      { flex: 1, gap: 2 },
                      idx > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.md },
                    ]}
                  >
                    <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                      {stat.label}
                    </T>
                    <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                      {stat.value}
                    </T>
                  </View>
                ))}
              </Row>
              <Row>
                {[
                  { label: 'Steps', value: formatWalkSteps(liveStats.steps, liveStats.distanceM) },
                  { label: 'Est. calories', value: formatCaloriesEstimate(liveStats.caloriesKcal) },
                ].map((stat, idx) => (
                  <View
                    key={stat.label}
                    accessible
                    accessibilityLabel={`${stat.label}: ${stat.value}`}
                    style={[
                      { flex: 1, gap: 2 },
                      idx > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.md },
                    ]}
                  >
                    <T variant="caption" numberOfLines={1} adjustsFontSizeToFit>
                      {stat.label}
                    </T>
                    <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                      {stat.value}
                    </T>
                  </View>
                ))}
              </Row>
            </View>
          )}

          {/* Auto-pause row */}
          <Row style={{ justifyContent: 'space-between', gap: SPACE.sm }}>
            <T
              variant="label"
              style={{ flex: 1 }}
              numberOfLines={isLargeText ? undefined : 1}
              importantForAccessibility="no"
            >
              Auto-pause when still
            </T>
            <Toggle
              label="Auto-pause when still"
              value={meta?.autoPauseEnabled ?? settings.autoPauseEnabled}
              onChange={handleToggleAutoPause}
            />
          </Row>
        </ScrollView>

        {/* Pinned Start (ready phase) OR Pause / Resume + Hold to finish (recording phase) */}
        {isReady ? (
          <View
            style={{
              gap: SPACE.sm,
              paddingHorizontal: GUTTER,
              paddingTop: SPACE.xs,
              paddingBottom: Math.max(SPACE.md, insets.bottom + SPACE.sm),
            }}
          >
            <Button
              icon={Play}
              label="Start"
              loading={starting}
              disabled={!readyFix || starting}
              onPress={() => void beginRecording(false)}
            />
            {offerNoGps && !readyFix ? (
              <Button
                variant="secondary"
                label="Start without GPS"
                disabled={starting}
                onPress={() => void beginRecording(true)}
              />
            ) : null}
          </View>
        ) : (
          <View
            style={{
              flexDirection: isLargeText ? 'column' : 'row',
              gap: SPACE.sm,
              paddingHorizontal: GUTTER,
              paddingTop: SPACE.xs,
              paddingBottom: Math.max(SPACE.md, insets.bottom + SPACE.sm),
            }}
          >
            <Button
              variant="secondary"
              icon={isPaused ? Play : Pause}
              label={isPaused ? 'Resume' : 'Pause'}
              onPress={handleTogglePause}
              style={isLargeText ? undefined : { flex: 1 }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hold to finish walk"
              accessibilityHint="Press and hold for one second to finish and save"
              accessibilityState={{ disabled: finishing, busy: finishing }}
              disabled={finishing}
              onPressIn={handleHoldStart}
              onPressOut={handleHoldCancel}
              style={{
                ...(isLargeText ? {} : { flex: 1.25 }),
                minHeight: CONTROL.button,
                paddingHorizontal: SPACE.sm,
                paddingVertical: isLargeText ? SPACE.sm : 0,
                borderRadius: RADIUS.md,
                backgroundColor: surfaces.primary,
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Animated.View
                pointerEvents="none"
                style={{
                  ...StyleSheet.absoluteFillObject,
                  backgroundColor: colors.done,
                  transform: [{ scaleX: holdAnim }],
                  opacity: holding ? 0.9 : 0,
                }}
              />
              <Row style={{ gap: SPACE.xs }}>
                <Check size={17} color={colors.onPrimary} strokeWidth={2.4} />
                <T variant="strong" color={colors.onPrimary} numberOfLines={isLargeText ? 2 : 1} adjustsFontSizeToFit>
                  {finishing ? 'Saving…' : holding ? 'Keep holding…' : 'Hold to finish'}
                </T>
              </Row>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: HAIRLINE,
  },
});
