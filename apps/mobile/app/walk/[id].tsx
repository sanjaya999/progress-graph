/**
 * Walk detail screen:
 * - OpenFreeMap route with start & end markers and visible attribution.
 * - Distance, moving time, elapsed time, average pace, elevation gain, steps,
 *   and estimated calories.
 * - 1 km splits with horizontal bars.
 * - Pace & elevation SVG charts (sampled for smooth rendering on 2h+ walks).
 * - Rename, Delete with confirmation, and Share as image (hides first & last
 *   200 m by default for privacy).
 */
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Pencil, Share2, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Text as SvgText } from 'react-native-svg';

import { WalkTracker } from '../../modules/walk-tracker';
import {
  Button,
  Divider,
  EmptyState,
  Field,
  IconButton,
  Row,
  Section,
  Sheet,
  T,
  Toggle,
} from '../../src/components/ui';
import { MAP_ATTRIBUTION, WalkMap } from '../../src/features/walk/WalkMap';
import type { WalkMapHandle } from '../../src/features/walk/WalkMap';
import { exportSavedWalk } from '../../src/features/walk/healthExport';
import { useWalkData } from '../../src/features/walk/useWalkData';
import { longDate } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../src/lib/tokens';
import { decodeRoute } from '../../src/lib/walk/codec';
import {
  evaluateShareRoute,
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatSpeed,
  formatTime12h,
  formatWalkClock,
  formatWalkSteps,
  haversineM,
  movingMsBetween,
  simplifyForDrawing,
  smoothElevation,
  summarizeTrack,
} from '../../src/lib/walk/math';
import { isRide } from '../../src/lib/walk/ride';
import { confirmWalk, deleteWalk, readWalkRoute, renameWalk, updateWalkSettings, useWalkStore } from '../../src/lib/walk/store';
import type { CleanPoint } from '../../src/lib/walk/types';

function MiniLineChart({
  label,
  values,
  unit,
  invertY = false,
  formatValue,
}: {
  label: string;
  values: readonly number[];
  unit: string;
  invertY?: boolean;
  formatValue: (v: number) => string;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const height = 112;
  const padTop = 10;
  const padBottom = 22;
  const plotH = height - padTop - padBottom;

  const { d, min, max } = useMemo(() => {
    if (values.length < 2 || width <= 0) return { d: '', min: 0, max: 0 };
    // Downsample to at most 80 points for crisp, jank-free SVG drawing.
    const step = Math.max(1, Math.floor(values.length / 80));
    const sampled: number[] = [];
    for (let i = 0; i < values.length; i += step) sampled.push(values[i]);
    if (sampled[sampled.length - 1] !== values[values.length - 1]) {
      sampled.push(values[values.length - 1]);
    }
    let lo = sampled[0];
    let hi = sampled[0];
    for (const v of sampled) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = Math.max(0.01, hi - lo);
    const plotW = width - GUTTER * 2;
    const toX = (i: number) => (i / Math.max(1, sampled.length - 1)) * plotW;
    const toY = (v: number) => {
      const norm = (v - lo) / span;
      return padTop + (invertY ? norm : 1 - norm) * plotH;
    };
    let path = '';
    for (let i = 0; i < sampled.length; i++) {
      path += `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)} ${toY(sampled[i]).toFixed(1)}`;
    }
    return { d: path, min: lo, max: hi };
  }, [values, width, invertY, plotH]);

  if (values.length < 2) return null;

  const lowLabel = `${invertY ? 'Fastest' : 'Low'} ${formatValue(min)} ${unit}`.trim();
  const highLabel = `${invertY ? 'Slowest' : 'High'} ${formatValue(max)} ${unit}`.trim();

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${label}, ${lowLabel}, ${highLabel}`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ paddingHorizontal: GUTTER, height, marginBottom: SPACE.sm }}
    >
      {width > 0 ? (
        <Svg width={width - GUTTER * 2} height={height}>
          <Path d={d} fill="none" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          <SvgText x={0} y={height - 4} fontSize={11} fill={colors.ink2}>
            {lowLabel}
          </SvgText>
          <SvgText x={width - GUTTER * 2} y={height - 4} fontSize={11} fill={colors.ink2} textAnchor="end">
            {highLabel}
          </SvgText>
        </Svg>
      ) : null}
    </View>
  );
}

export default function WalkDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, surfaces, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const isLargeText = fontScale >= 1.5 || (fontScale >= 1.25 && screenWidth <= 380);
  const data = useWalkData();
  const { settings } = useWalkStore();
  const mapRef = useRef<WalkMapHandle>(null);

  const walk = useMemo(() => data.feed.find((w) => w.id === id) ?? null, [data.feed, id]);
  const ride = walk !== null && isRide(walk);

  const [renameOpen, setRenameOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const hideEnds = settings.shareHideEnds;
  const setHideEnds = (next: boolean) => {
    void updateWalkSettings({ shareHideEnds: next }).catch(() => {});
  };
  const [shareUri, setShareUri] = useState<string | null>(null);
  const [renderingShare, setRenderingShare] = useState(false);
  const [loadedRoute, setLoadedRoute] = useState<string | null>(null);

  const walkId = walk?.id ?? null;
  const walkRouteEncoded = walk?.routeEncoded ?? null;
  const walkHasRoute = Boolean(walk?.hasRoute);

  // Load full route from per-walk file on demand when opening an app walk.
  useEffect(() => {
    if (!walkId || walkRouteEncoded || !walkHasRoute) {
      setLoadedRoute(null);
      return;
    }
    let active = true;
    void readWalkRoute(walkId)
      .then((encoded) => {
        if (active) setLoadedRoute(encoded);
      })
      .catch(() => {
        if (active) setLoadedRoute(null);
      });
    return () => {
      active = false;
    };
  }, [walkId, walkRouteEncoded, walkHasRoute]);

  const effectiveRouteEncoded = walk?.routeEncoded ?? loadedRoute;

  const routePoints = useMemo<CleanPoint[]>(() => {
    if (!effectiveRouteEncoded) return [];
    try {
      return decodeRoute(effectiveRouteEncoded);
    } catch {
      return [];
    }
  }, [effectiveRouteEncoded]);

  const summary = useMemo(() => {
    if (!walk) return null;
    if (routePoints.length < 2) {
      return {
        distanceM: walk.distanceM,
        movingMs: walk.movingMs,
        elapsedMs: walk.elapsedMs,
        avgPaceSecPerKm: walk.avgPaceSecPerKm,
        elevationGainM: walk.elevationGainM,
        elevationLossM: walk.elevationLossM,
        steps: walk.steps,
        caloriesKcal: walk.caloriesKcal,
        splits: [],
      };
    }
    return summarizeTrack(routePoints, {
      steps: walk.steps,
      weightKg: walk.weightKg,
      startedAt: walk.startedAt,
      endedAt: walk.endedAt,
    });
  }, [walk, routePoints]);

  const { paceSeries, elevationSeries } = useMemo(() => {
    if (routePoints.length < 4) return { paceSeries: [] as number[], elevationSeries: [] as number[] };
    const elev = smoothElevation(routePoints).filter((v): v is number => v !== null);
    // Compute windowed samples (every ~30 m) for the chart: pace, or km/h of a ride.
    const paces: number[] = [];
    let accDist = 0;
    let accMs = 0;
    for (let i = 1; i < routePoints.length; i++) {
      const prev = routePoints[i - 1];
      const curr = routePoints[i];
      if (curr.segment !== prev.segment) {
        accDist = 0;
        accMs = 0;
        continue;
      }
      const step = haversineM(prev.lat, prev.lng, curr.lat, curr.lng);
      accDist += step;
      accMs += movingMsBetween(step, curr.timeMs - prev.timeMs);
      if (accDist >= 30 && accMs > 0) {
        const pace = (accMs / 1000) / (accDist / 1000);
        if (ride) paces.push(3600 / pace);
        else if (pace >= 180 && pace <= 1800) paces.push(pace);
        accDist = 0;
        accMs = 0;
      }
    }
    return { paceSeries: paces, elevationSeries: elev };
  }, [routePoints, ride]);

  const shareEval = useMemo(() => evaluateShareRoute(routePoints, hideEnds, 200), [routePoints, hideEnds]);

  // Render preview image whenever the share modal opens or privacy toggle flips.
  useEffect(() => {
    if (!shareOpen || !walk || !WalkTracker.available) return;
    let active = true;
    setRenderingShare(true);
    (async () => {
      try {
        const drawn = simplifyForDrawing(shareEval.points, 0.00004, 300);
        // Only attach a live map snapshot when user opted to include full route (so 200m trim is never bypassed by map tiles).
        const snap = !hideEnds ? await mapRef.current?.takeSnapshot() : null;
        const uri = await WalkTracker.renderShareCard({
          title: walk.title,
          dateLabel: `${longDate(walk.dateKey)} · ${formatTime12h(walk.startedAt)}`,
          distanceLabel: formatDistanceKm(walk.distanceM),
          timeLabel: formatWalkClock(walk.movingMs),
          paceLabel: ride ? formatSpeed(walk.avgPaceSecPerKm) : formatPace(walk.avgPaceSecPerKm),
          stepsLabel: formatWalkSteps(walk.steps, walk.distanceM, walk.stepsCounted),
          caloriesLabel: formatCaloriesEstimate(ride ? null : walk.caloriesKcal),
          dark: mode === 'dark',
          accentColor: colors.primary,
          points: drawn.map((pt) => ({ lat: pt.lat, lng: pt.lng, segment: pt.segment })),
          mapSnapshotPath: snap,
          attribution: snap ? MAP_ATTRIBUTION : '',
          showEndpoints: !hideEnds,
        });
        if (active) setShareUri(uri);
      } catch {
        if (active) setShareUri(null);
      } finally {
        if (active) setRenderingShare(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [shareOpen, hideEnds, shareEval.points, walk, ride, mode, colors.primary]);

  if (!walk || !summary) {
    return (
      <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
        <Row style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
          <IconButton icon={ArrowLeft} label="Back" onPress={() => router.back()} />
        </Row>
        <EmptyState text="Walk not found" />
      </View>
    );
  }

  const isOwn = walk.source === 'app';
  const formatRate = ride ? formatSpeed : formatPace;

  const handleConfirmWalk = async () => {
    try {
      await confirmWalk(walk.id);
      haptics.success();
    } catch {
      toast('Could not save', { alert: true });
      return;
    }
    await exportSavedWalk(walk.id).catch(() => {});
  };

  const handleRename = async () => {
    const trimmed = titleInput.trim();
    if (!trimmed) return;
    try {
      await renameWalk(walk.id, trimmed);
      haptics.success();
      setRenameOpen(false);
    } catch {
      toast('Could not rename walk', { alert: true });
    }
  };

  const handleDelete = () => {
    Alert.alert('Delete this walk?', 'This walk will be removed from your history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteWalk(walk.id);
            haptics.tap();
            router.back();
          } catch {
            toast('Could not delete walk', { alert: true });
          }
        },
      },
    ]);
  };

  const handleShareNow = async () => {
    if (!shareUri) return;
    try {
      await Sharing.shareAsync(shareUri, { mimeType: 'image/png', dialogTitle: walk.title });
    } catch {
      toast('Could not share image', { alert: true });
    }
  };

  const fullSplits = summary.splits.filter((s) => s.distanceM >= 990);
  const fastestPool = fullSplits.length > 0 ? fullSplits : summary.splits;
  const fastestSplit = fastestPool.reduce(
    (best, s) => (s.paceSecPerKm > 0 && s.paceSecPerKm < best ? s.paceSecPerKm : best),
    Infinity,
  );
  const fastestAnySplit = summary.splits.reduce(
    (best, s) => (s.paceSecPerKm > 0 && s.paceSecPerKm < best ? s.paceSecPerKm : best),
    Infinity,
  );

  const primaryMetrics = [
    { label: 'Moving time', value: formatWalkClock(walk.movingMs) },
    { label: 'Elapsed time', value: formatWalkClock(walk.elapsedMs) },
    { label: ride ? 'Avg speed' : 'Avg pace', value: formatRate(walk.avgPaceSecPerKm) },
  ];
  const secondaryMetrics = [
    { label: 'Elevation gain', value: `${Math.round(summary.elevationGainM)} m` },
    { label: 'Steps', value: formatWalkSteps(walk.steps, walk.distanceM, walk.stepsCounted) },
    { label: 'Est. calories', value: formatCaloriesEstimate(ride ? null : walk.caloriesKcal) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      {/* Header — splits actions and title into two rows at large font scale so title never clips */}
      {isLargeText ? (
        <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, gap: SPACE.xs }}>
          <Row style={{ justifyContent: 'space-between', gap: SPACE.sm }}>
            <IconButton icon={ArrowLeft} label="Back" onPress={() => router.back()} />
            <Row style={{ gap: SPACE.sm }}>
              {isOwn ? (
                <IconButton
                  icon={Pencil}
                  label="Rename walk"
                  size={36}
                  onPress={() => {
                    setTitleInput(walk.title);
                    setRenameOpen(true);
                  }}
                />
              ) : null}
              <IconButton icon={Share2} label="Share walk" size={36} onPress={() => setShareOpen(true)} />
              {isOwn ? <IconButton icon={Trash2} label="Delete walk" size={36} color={colors.miss} onPress={handleDelete} /> : null}
            </Row>
          </Row>
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${walk.title}, ${longDate(walk.dateKey)} at ${formatTime12h(walk.startedAt)}`}
          >
            <T variant="heading">{walk.title}</T>
            <T variant="caption">
              {longDate(walk.dateKey)} · {formatTime12h(walk.startedAt)}
              {walk.source === 'health_connect' && walk.sourceApp ? ` · ${walk.sourceApp}` : ''}
            </T>
          </View>
        </View>
      ) : (
        <Row style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
          <IconButton icon={ArrowLeft} label="Back" onPress={() => router.back()} />
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${walk.title}, ${longDate(walk.dateKey)} at ${formatTime12h(walk.startedAt)}`}
            style={{ flex: 1, minWidth: 0 }}
          >
            <T variant="heading" numberOfLines={1}>
              {walk.title}
            </T>
            <T variant="caption" numberOfLines={2}>
              {longDate(walk.dateKey)} · {formatTime12h(walk.startedAt)}
              {walk.source === 'health_connect' && walk.sourceApp ? ` · ${walk.sourceApp}` : ''}
            </T>
          </View>
          {isOwn ? (
            <IconButton
              icon={Pencil}
              label="Rename walk"
              size={36}
              onPress={() => {
                setTitleInput(walk.title);
                setRenameOpen(true);
              }}
            />
          ) : null}
          <IconButton icon={Share2} label="Share walk" size={36} onPress={() => setShareOpen(true)} />
          {isOwn ? <IconButton icon={Trash2} label="Delete walk" size={36} color={colors.miss} onPress={handleDelete} /> : null}
        </Row>
      )}

      <ScrollView contentContainerStyle={{ paddingBottom: Math.max(SPACE.xxl, insets.bottom + SPACE.xl) }}>
        {/* Route map */}
        {routePoints.length >= 2 ? (
          <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm }}>
            <WalkMap
              ref={mapRef}
              points={routePoints}
              showEndpoints
              style={{ height: 260, borderRadius: RADIUS.lg, borderWidth: HAIRLINE, borderColor: colors.hairline }}
            />
          </View>
        ) : null}

        {/* Hero distance + primary metrics */}
        <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, paddingBottom: SPACE.lg, gap: SPACE.md }}>
          <View accessible accessibilityLabel={`Distance: ${formatDistanceKm(walk.distanceM)}`}>
            <T variant="caption">Distance</T>
            <T variant={isLargeText ? 'title' : 'hero'} numberOfLines={isLargeText ? undefined : 1} adjustsFontSizeToFit>
              {formatDistanceKm(walk.distanceM)}
            </T>
          </View>

          {/* Calories stay out until its owner says it was a walk. */}
          {ride ? (
            <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.sm }}>
              <T variant="label">Looks like a ride</T>
              <Button small variant="secondary" label="It was a walk" onPress={() => void handleConfirmWalk()} />
            </Row>
          ) : null}

          {isLargeText ? (
            <View style={{ gap: SPACE.sm }}>
              {primaryMetrics.map((stat) => (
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
            <Row>
              {primaryMetrics.map((stat, idx) => (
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
          )}

          <Divider />

          {isLargeText ? (
            <View style={{ gap: SPACE.sm }}>
              {secondaryMetrics.map((stat) => (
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
            <Row>
              {secondaryMetrics.map((stat, idx) => (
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
          )}
        </View>

        {/* Splits per km */}
        {summary.splits.length > 0 ? (
          <>
            <Divider />
            <Section title="Splits">
              <View style={{ paddingHorizontal: GUTTER, gap: SPACE.sm, paddingBottom: SPACE.md }}>
                {summary.splits.map((split) => {
                  // Bar length is proportional to speed (fastest / pace), with a small floor so slow splits remain visible.
                  const ratio =
                    split.paceSecPerKm > 0 && Number.isFinite(fastestAnySplit)
                      ? Math.max(0.15, Math.min(1, fastestAnySplit / split.paceSecPerKm))
                      : 0.15;
                  const isFastest =
                    fastestPool.length > 1 &&
                    (fullSplits.length === 0 || split.distanceM >= 990) &&
                    split.paceSecPerKm === fastestSplit;
                  const kmText = split.distanceM >= 990 ? `Km ${split.index}` : `${(split.distanceM / 1000).toFixed(2)} km`;
                  const paceText = formatRate(split.paceSecPerKm).replace(' /km', '');
                  const elevText =
                    split.elevationDeltaM >= 0
                      ? `+${Math.round(split.elevationDeltaM)}m`
                      : `${Math.round(split.elevationDeltaM)}m`;
                  const splitA11y = `${kmText}, ${ride ? 'speed' : 'pace'} ${formatRate(split.paceSecPerKm)}, elevation ${elevText}`;
                  return isLargeText ? (
                    <View key={split.index} accessible accessibilityLabel={splitA11y} style={{ gap: SPACE.xs }}>
                      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.xs }}>
                        <T variant="label">{kmText}</T>
                        <T variant="strong">{paceText}</T>
                        <T variant="caption">{elevText}</T>
                      </Row>
                      <View
                        style={{
                          height: 10,
                          borderRadius: RADIUS.pill,
                          backgroundColor: surfaces.sunken,
                          overflow: 'hidden',
                        }}
                      >
                        <View
                          style={{
                            width: `${Math.round(ratio * 100)}%`,
                            height: '100%',
                            borderRadius: RADIUS.pill,
                            backgroundColor: isFastest ? colors.done : colors.primary,
                          }}
                        />
                      </View>
                    </View>
                  ) : (
                    <View
                      key={split.index}
                      accessible
                      accessibilityLabel={splitA11y}
                      style={{ flexDirection: 'row', gap: SPACE.sm, alignItems: 'center' }}
                    >
                      <T variant="label" numberOfLines={1} style={{ minWidth: 48 }}>
                        {split.distanceM >= 990 ? `Km ${split.index}` : `${(split.distanceM / 1000).toFixed(2)}`}
                      </T>
                      <View
                        style={{
                          flex: 1,
                          height: 10,
                          borderRadius: RADIUS.pill,
                          backgroundColor: surfaces.sunken,
                          overflow: 'hidden',
                        }}
                      >
                        <View
                          style={{
                            width: `${Math.round(ratio * 100)}%`,
                            height: '100%',
                            borderRadius: RADIUS.pill,
                            backgroundColor: isFastest ? colors.done : colors.primary,
                          }}
                        />
                      </View>
                      <T variant="strong" numberOfLines={1} style={{ minWidth: 56, textAlign: 'right' }}>
                        {paceText}
                      </T>
                      <T variant="caption" numberOfLines={1} style={{ minWidth: 44, textAlign: 'right' }}>
                        {elevText}
                      </T>
                    </View>
                  );
                })}
              </View>
            </Section>
          </>
        ) : null}

        {/* Pace chart */}
        {paceSeries.length >= 2 ? (
          <>
            <Divider />
            <Section title={ride ? 'Speed' : 'Pace'}>
              <MiniLineChart
                label={ride ? 'Speed chart' : 'Pace chart'}
                values={paceSeries}
                unit={ride ? 'km/h' : ''}
                invertY={!ride}
                formatValue={(v) => (ride ? String(Math.round(v)) : formatPace(v))}
              />
            </Section>
          </>
        ) : null}

        {/* Elevation chart */}
        {elevationSeries.length >= 2 ? (
          <>
            <Divider />
            <Section title="Elevation">
              <MiniLineChart
                label="Elevation chart"
                values={elevationSeries}
                unit="m"
                formatValue={(v) => String(Math.round(v))}
              />
            </Section>
          </>
        ) : null}
      </ScrollView>

      {/* Rename sheet */}
      <Sheet visible={renameOpen} onClose={() => setRenameOpen(false)} title="Rename walk">
        <View style={{ gap: SPACE.lg }}>
          <Field label="Title" value={titleInput} onChangeText={setTitleInput} placeholder="Morning walk" />
          <Button label="Save title" onPress={handleRename} />
        </View>
      </Sheet>

      {/* Share as image sheet */}
      <Sheet visible={shareOpen} onClose={() => setShareOpen(false)} title="Share walk">
        <View style={{ gap: SPACE.md }}>
          <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
            <View style={{ flex: 1 }}>
              <T variant="strong">Hide start and end</T>
              <T variant="caption">Cuts 200 m off both ends</T>
            </View>
            <Toggle label="Hide start and end" value={hideEnds} onChange={setHideEnds} />
          </Row>

          {(() => {
            const maxH = isLargeText
              ? Math.min(240, Math.max(170, Math.round(screenHeight * 0.3)))
              : Math.min(340, Math.max(220, Math.round(screenHeight * 0.42)));
            const maxW = Math.max(160, screenWidth - GUTTER * 2);
            const previewW = Math.min(maxW, Math.round(maxH * (1080 / 1350)));
            const previewH = Math.round(previewW * (1350 / 1080));
            return (
              <View style={{ alignItems: 'center', gap: SPACE.xs }}>
                <View
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={
                    shareUri
                      ? `Walk share card preview for ${walk.title}, ${formatDistanceKm(walk.distanceM)}, ${formatWalkClock(walk.movingMs)}`
                      : renderingShare
                        ? 'Preparing share image'
                        : 'Share preview unavailable'
                  }
                  style={{
                    width: previewW,
                    height: previewH,
                    borderRadius: RADIUS.lg,
                    backgroundColor: surfaces.sunken,
                    borderWidth: HAIRLINE,
                    borderColor: colors.hairline,
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {shareUri ? (
                    <Image source={{ uri: shareUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                  ) : (
                    <T variant="caption">{renderingShare ? 'Preparing image…' : 'Preview unavailable'}</T>
                  )}
                </View>
                {hideEnds ? (
                  <T variant="caption" style={{ textAlign: 'center' }}>
                    {shareEval.hiddenBecauseShort
                      ? 'Route hidden — too short to cut both ends'
                      : '200 m hidden at each end'}
                  </T>
                ) : null}
              </View>
            );
          })()}

          <Button
            icon={Share2}
            label="Share image"
            loading={renderingShare}
            disabled={!shareUri}
            onPress={handleShareNow}
          />
        </View>
      </Sheet>
    </View>
  );
}
