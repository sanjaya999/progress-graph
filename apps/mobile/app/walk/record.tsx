/**
 * Full-screen live GPS walk recording screen.
 * - Live OpenFreeMap route + current position dot + visible attribution.
 * - Large moving time, distance, current & average pace, steps and est. calories.
 * - Pause, Resume, Auto-pause toggle, Hold-to-Finish (120Hz Animated.spring),
 *   and Discard with confirmation.
 * - Handles weak GPS, location off, approximate-only permission, mid-walk
 *   permission loss, and battery saver.
 */
import { formatDateKey } from '@progress-graph/core';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeft,
  BatteryLow,
  Check,
  MapPinOff,
  Pause,
  Play,
  SignalLow,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, PermissionsAndroid, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WalkTracker } from '../../modules/walk-tracker';
import type { ActiveWalkSnapshot } from '../../modules/walk-tracker';
import { Button, Divider, IconButton, Row, T, Toggle } from '../../src/components/ui';
import { WalkMap } from '../../src/features/walk/WalkMap';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { haptics, toast } from '../../src/lib/haptics';
import { useTheme } from '../../src/lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../../src/lib/tokens';
import { generateUuid } from '../../src/lib/uuid';
import { encodeRoute } from '../../src/lib/walk/codec';
import {
  cleanTrack,
  defaultWalkTitle,
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatWalkClock,
  rollingPaceSecPerKm,
  summarizeTrack,
} from '../../src/lib/walk/math';
import {
  markWalkSavedToHealthConnect,
  saveFinishedWalk,
  updateWalkSettings,
  useWalkStore,
} from '../../src/lib/walk/store';
import { WALK_FORMAT_VERSION } from '../../src/lib/walk/types';
import type { WalkRecord } from '../../src/lib/walk/types';

const HOLD_FINISH_MS = 1200;
const SPRING_CONFIG = { stiffness: 260, damping: 2 * Math.sqrt(260), mass: 1, useNativeDriver: true };

export default function WalkRecordScreen() {
  const { account } = useAuth();
  const { colors, surfaces } = useTheme();
  const { settings } = useWalkStore();
  const insets = useSafeAreaInsets();
  const accountId = account?.id ?? null;

  const [snapshot, setSnapshot] = useState<ActiveWalkSnapshot | null>(null);
  const [weightKg, setWeightKg] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [holding, setHolding] = useState(false);
  const holdAnim = useRef(new Animated.Value(0)).current;
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishingRef = useRef(false);
  const autoPauseInitialRef = useRef(settings.autoPauseEnabled);
  const finishActionRef = useRef<() => void>(() => {});

  // Load latest body weight for live calorie estimate.
  useEffect(() => {
    api.weight
      .history('90d')
      .then(({ weightLogs }) => {
        if (weightLogs.length > 0) setWeightKg(weightLogs[0].weightKg);
      })
      .catch(() => {});
  }, []);

  const commitFinish = useCallback(async () => {
    if (!accountId || finishingRef.current) return;
    finishingRef.current = true;
    setFinishing(true);
    try {
      const stopped = WalkTracker.stopRecording(true) ?? WalkTracker.getActiveWalk(accountId) ?? snapshot;
      WalkTracker.discardActiveWalk(accountId);
      if (!stopped) {
        router.back();
        return;
      }
      const cleaned = cleanTrack(stopped.points);
      const endedAt = Date.now();
      const summary = summarizeTrack(cleaned, {
        steps: stopped.steps,
        weightKg,
        startedAt: stopped.startedAt,
        endedAt,
      });
      const walk: WalkRecord = {
        version: WALK_FORMAT_VERSION,
        id: stopped.id,
        title: defaultWalkTitle(stopped.startedAt),
        startedAt: stopped.startedAt,
        endedAt,
        dateKey: formatDateKey(new Date(stopped.startedAt)),
        source: 'app',
        sourceApp: null,
        externalId: null,
        distanceM: Math.max(summary.distanceM, stopped.distanceM),
        movingMs: Math.max(summary.movingMs, stopped.movingMs),
        elapsedMs: Math.max(summary.elapsedMs, stopped.elapsedMs),
        avgPaceSecPerKm: summary.avgPaceSecPerKm,
        elevationGainM: summary.elevationGainM,
        elevationLossM: summary.elevationLossM,
        steps: stopped.steps,
        caloriesKcal: summary.caloriesKcal,
        weightKg,
        routeEncoded: cleaned.length >= 2 ? encodeRoute(cleaned) : null,
        updatedAt: endedAt,
        deletedAt: null,
      };
      await saveFinishedWalk(walk);
      if (settings.saveToHealthConnect) {
        const perms = await WalkTracker.getPermissionsStatus();
        if (perms.healthConnectWriteGranted) {
          const exported = await WalkTracker.writeWalkToHealthConnect({
            id: walk.id,
            title: walk.title,
            startedAt: walk.startedAt,
            endedAt: walk.endedAt,
            distanceM: walk.distanceM,
            steps: walk.steps,
            route: cleaned.map((pt) => ({ lat: pt.lat, lng: pt.lng, timeMs: pt.timeMs, altitudeM: pt.altitudeM })),
          });
          if (exported) await markWalkSavedToHealthConnect(walk.id);
        }
      }
      haptics.success();
      router.replace(`/walk/${walk.id}`);
    } catch {
      toast('Could not save walk', { alert: true });
      finishingRef.current = false;
      setFinishing(false);
    }
  }, [accountId, snapshot, weightKg, settings.saveToHealthConnect]);

  const finishAndSave = useCallback(() => {
    if (!accountId || finishingRef.current) return;
    const current = WalkTracker.getActiveWalk(accountId) ?? snapshot;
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
              router.back();
            },
          },
        ],
      );
      return;
    }
    void commitFinish();
  }, [accountId, snapshot, commitFinish]);

  finishActionRef.current = finishAndSave;

  // Start or attach to the foreground walk recording service ONCE on mount.
  useEffect(() => {
    if (!accountId || !WalkTracker.available) return;
    let active = true;
    (async () => {
      const existing = WalkTracker.getActiveWalk(accountId);
      const id = existing?.id ?? generateUuid();
      const started = await WalkTracker.startRecording({
        id,
        accountId,
        autoPauseEnabled: autoPauseInitialRef.current,
        notificationUrl: Linking.createURL('walk/record'),
      });
      if (!active) return;
      if (!started) {
        toast('Location permission is needed to record a walk', { alert: true });
        router.back();
        return;
      }
      setSnapshot(WalkTracker.getActiveWalk(accountId));
    })();

    const subUpdate = WalkTracker.addUpdateListener((next) => {
      if (next && next.accountId === accountId) setSnapshot(next);
    });
    const subAction = WalkTracker.addActionListener((action) => {
      if (action === 'finish') finishActionRef.current();
    });
    return () => {
      active = false;
      subUpdate.remove();
      subAction.remove();
    };
  }, [accountId]);

  const cleanedPoints = useMemo(() => cleanTrack(snapshot?.points ?? []), [snapshot?.points]);

  const liveStats = useMemo(() => {
    const summary = summarizeTrack(cleanedPoints, {
      steps: snapshot?.steps ?? 0,
      weightKg,
      startedAt: snapshot?.startedAt,
      endedAt: Date.now(),
    });
    const distanceM = Math.max(summary.distanceM, snapshot?.distanceM ?? 0);
    const movingMs = Math.max(summary.movingMs, snapshot?.movingMs ?? 0);
    const avgPace = distanceM >= 20 && movingMs > 0 ? (movingMs / 1000) / (distanceM / 1000) : null;
    const currentPace = rollingPaceSecPerKm(cleanedPoints, 20);
    return {
      distanceM,
      movingMs,
      avgPace,
      currentPace,
      steps: snapshot?.steps ?? 0,
      caloriesKcal: summary.caloriesKcal,
    };
  }, [cleanedPoints, snapshot, weightKg]);

  const currentCoord = useMemo(() => {
    const pts = snapshot?.points;
    if (!pts || pts.length === 0) return null;
    const last = pts[pts.length - 1];
    return { lat: last.lat, lng: last.lng };
  }, [snapshot?.points]);

  const isPaused = snapshot?.status === 'paused' || snapshot?.status === 'auto_paused';

  const handleTogglePause = () => {
    haptics.tap();
    if (isPaused) WalkTracker.resumeRecording();
    else WalkTracker.pauseRecording();
  };

  const handleToggleAutoPause = (on: boolean) => {
    void updateWalkSettings({ autoPauseEnabled: on });
    WalkTracker.setAutoPause(on);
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
          router.back();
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

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas }}>
      {/* Live full-screen map */}
      <View style={{ flex: 1, position: 'relative' }}>
        <WalkMap
          points={cleanedPoints}
          current={currentCoord}
          followCurrent
          style={StyleSheet.absoluteFill}
        />

        {/* Top bar overlaid on map */}
        <View
          style={{
            position: 'absolute',
            top: insets.top + SPACE.sm,
            left: GUTTER,
            right: GUTTER,
            gap: SPACE.xs,
          }}
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <IconButton icon={ArrowLeft} label="Back to Walk" onPress={() => router.back()} />
            <View
              style={{
                paddingHorizontal: SPACE.md,
                paddingVertical: 6,
                borderRadius: RADIUS.pill,
                backgroundColor: surfaces.raised,
                borderWidth: HAIRLINE,
                borderColor: colors.hairline,
              }}
            >
              <T
                variant="caption"
                color={isPaused ? colors.semi : colors.done}
                style={{ fontWeight: '700' }}
              >
                {snapshot?.status === 'auto_paused'
                  ? 'Auto-paused'
                  : snapshot?.status === 'paused'
                    ? 'Paused'
                    : snapshot?.status === 'permission_lost'
                      ? 'Permission needed'
                      : 'Recording'}
              </T>
            </View>
            <IconButton icon={Trash2} label="Discard walk" color={colors.miss} onPress={handleDiscard} />
          </Row>

          {/* Status banners for weak GPS, location off, approximate-only, permission lost, battery saver */}
          {snapshot && !snapshot.locationEnabled ? (
            <Pressable
              accessibilityRole="button"
              onPress={WalkTracker.openLocationSettings}
              style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
            >
              <MapPinOff size={15} color={colors.miss} />
              <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
                Location is off. Tap to turn it on.
              </T>
            </Pressable>
          ) : null}

          {snapshot?.status === 'permission_lost' ? (
            <Pressable
              accessibilityRole="button"
              onPress={handleRegrantLocation}
              style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.miss }]}
            >
              <AlertTriangle size={15} color={colors.miss} />
              <T variant="caption" color={colors.miss} style={{ flex: 1, fontWeight: '600' }}>
                Location permission removed. Tap to allow again.
              </T>
            </Pressable>
          ) : null}

          {snapshot?.approximateOnly ? (
            <Pressable
              accessibilityRole="button"
              onPress={WalkTracker.openAppSettings}
              style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.semi }]}
            >
              <AlertTriangle size={15} color={colors.semi} />
              <T variant="caption" color={colors.semi} style={{ flex: 1 }}>
                Approximate location only. Enable precise location for accurate routes.
              </T>
            </Pressable>
          ) : null}

          {snapshot && snapshot.locationEnabled && snapshot.gpsQuality !== 'good' ? (
            <View style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}>
              <SignalLow size={15} color={colors.semi} />
              <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
                {snapshot.gpsQuality === 'none' ? 'Waiting for GPS signal' : 'Weak GPS signal'}
              </T>
            </View>
          ) : null}

          {snapshot?.batterySaver ? (
            <View style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}>
              <BatteryLow size={15} color={colors.ink2} />
              <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
                Battery saver is on; GPS updates may be less frequent.
              </T>
            </View>
          ) : null}

          {!settings.mapNoticeSeen ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => updateWalkSettings({ mapNoticeSeen: true })}
              style={[styles.banner, { backgroundColor: surfaces.raised, borderColor: colors.hairline }]}
            >
              <T variant="caption" color={colors.ink2} style={{ flex: 1 }}>
                Map tiles load from OpenFreeMap for the area shown. Tap to dismiss.
              </T>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Bottom live metrics & controls panel */}
      <View
        style={{
          backgroundColor: surfaces.canvas,
          borderTopWidth: HAIRLINE,
          borderTopColor: colors.hairline,
          paddingHorizontal: GUTTER,
          paddingTop: SPACE.lg,
          paddingBottom: Math.max(SPACE.lg, insets.bottom + SPACE.md),
          gap: SPACE.md,
        }}
      >
        {/* Hero time & distance */}
        <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <View>
            <T variant="caption">Time</T>
            <T variant="hero">{formatWalkClock(liveStats.movingMs)}</T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T variant="caption">Distance</T>
            <T variant="title">{formatDistanceKm(liveStats.distanceM)}</T>
          </View>
        </Row>

        <Divider />

        {/* Secondary 4-column figures */}
        <Row>
          {[
            { label: 'Pace', value: formatPace(liveStats.currentPace) },
            { label: 'Avg pace', value: formatPace(liveStats.avgPace) },
            { label: 'Steps', value: liveStats.steps.toLocaleString() },
            { label: 'Est. cal', value: formatCaloriesEstimate(liveStats.caloriesKcal) },
          ].map((stat, idx) => (
            <View
              key={stat.label}
              style={[
                { flex: 1, gap: 2 },
                idx > 0 && { borderLeftWidth: HAIRLINE, borderLeftColor: colors.hairline, paddingLeft: SPACE.sm },
              ]}
            >
              <T variant="caption">{stat.label}</T>
              <T variant="strong" numberOfLines={1} adjustsFontSizeToFit>
                {stat.value}
              </T>
            </View>
          ))}
        </Row>

        {/* Auto-pause row */}
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="label">Auto-pause when still</T>
          <Toggle
            label="Auto-pause when still"
            value={snapshot?.autoPauseEnabled ?? settings.autoPauseEnabled}
            onChange={handleToggleAutoPause}
          />
        </Row>

        {/* Pause / Resume + Hold to finish */}
        <Row style={{ gap: SPACE.md }}>
          <Button
            variant="secondary"
            icon={isPaused ? Play : Pause}
            label={isPaused ? 'Resume' : 'Pause'}
            onPress={handleTogglePause}
            style={{ flex: 1 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hold to finish walk"
            accessibilityHint="Press and hold for one second to finish and save"
            disabled={finishing}
            onPressIn={handleHoldStart}
            onPressOut={handleHoldCancel}
            style={{
              flex: 1.2,
              height: CONTROL.button,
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
              <T variant="strong" color={colors.onPrimary}>
                {finishing ? 'Saving…' : holding ? 'Keep holding…' : 'Hold to finish'}
              </T>
            </Row>
          </Pressable>
        </Row>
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
