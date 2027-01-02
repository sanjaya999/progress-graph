/**
 * One finished walk: its route on the map with the parts that were new, distance and time, pace,
 * height and every kilometre along the way, and rename, share and delete.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Share2, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader, HeaderIcon } from '../../src/components/BackHeader';
import { useCardWidth } from '../../src/components/graph/GraphCard';
import { MaterialSymbol } from '../../src/components/MaterialSymbol';
import { Button, EmptyState, Field, Sheet, T } from '../../src/components/ui';
import { exportSavedWalk } from '../../src/features/walk/healthExport';
import { AlongCard } from '../../src/features/walk/one/AlongCard';
import { ShareSheet } from '../../src/features/walk/one/ShareSheet';
import { Tiles } from '../../src/features/walk/Tiles';
import { useWalkData } from '../../src/features/walk/useWalkData';
import { WalkMap } from '../../src/features/walk/WalkMap';
import type { WalkMapHandle } from '../../src/features/walk/WalkMap';
import { formatNumber } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { fitOf } from '../../src/lib/nutritionView';
import { useTheme, useTint } from '../../src/lib/theme';
import { mapLook } from '../../src/lib/walk/mapLook';
import { quietLook } from '../../src/lib/tint';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../src/lib/tokens';
import { kilometresOf, placeAt, usualPace, wayOf } from '../../src/lib/walk/along';
import { decodeRoute } from '../../src/lib/walk/codec';
import { newGround } from '../../src/lib/walk/ground';
import { formatTime12h, formatWalkClock, formatWalkSteps, summarizeTrack } from '../../src/lib/walk/math';
import { isRide } from '../../src/lib/walk/ride';
import { confirmWalk, deleteWalk, readWalkRoute, renameWalk } from '../../src/lib/walk/store';
import type { CleanPoint } from '../../src/lib/walk/types';
import { dayWord, goalWord, paceClock } from '../../src/lib/walk/view';

const MAP = 280;
/** New ground shorter than this is not worth a word. */
const LEAST_NEW_M = 100;
/** The page is drawn first; what is new waits for that long. */
const AFTER_MS = 150;
const NOTHING_NEW = { freshM: 0, lines: [] as ReturnType<typeof newGround>['lines'] };

export default function WalkDetailScreen() {
  const { id, saved } = useLocalSearchParams<{ id: string; saved?: string }>();
  const { colors, surfaces, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const data = useWalkData();
  const mapRef = useRef<WalkMapHandle>(null);
  const { feed, today } = data;

  const walk = useMemo(() => feed.find((w) => w.id === id) ?? null, [feed, id]);
  const ride = walk !== null && isRide(walk);

  const [sheet, setSheet] = useState<'rename' | 'share' | null>(null);
  const [titleInput, setTitleInput] = useState('');
  /** Undefined while the file is read, null when there is none. */
  const [loadedRoute, setLoadedRoute] = useState<string | null | undefined>(undefined);
  const [picked, setPicked] = useState<number | null>(null);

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
    setLoadedRoute(undefined);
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
  const isReading = walkHasRoute && !walkRouteEncoded && loadedRoute === undefined;

  const routePoints = useMemo<CleanPoint[]>(() => {
    if (!effectiveRouteEncoded) return [];
    try {
      return decodeRoute(effectiveRouteEncoded);
    } catch {
      return [];
    }
  }, [effectiveRouteEncoded]);
  const hasMap = routePoints.length >= 2;

  const summary = useMemo(
    () => (walk && hasMap ? summarizeTrack(routePoints, { steps: walk.steps, weightKg: walk.weightKg, startedAt: walk.startedAt, endedAt: walk.endedAt }) : null),
    [walk, hasMap, routePoints],
  );
  const way = useMemo(() => wayOf(routePoints), [routePoints]);
  const kilometres = useMemo(() => kilometresOf(way), [way]);
  const usual = useMemo(() => (walkId ? usualPace(feed, walkId) : null), [feed, walkId]);
  const spot = useMemo(() => (picked === null ? null : placeAt(way, (picked / 80) * way.distanceM)), [picked, way]);

  const [fresh, setFresh] = useState(NOTHING_NEW);
  useEffect(() => {
    if (!walk || ride || !hasMap) {
      setFresh(NOTHING_NEW);
      return;
    }
    const timer = setTimeout(() => setFresh(newGround(walk, routePoints, feed)), AFTER_MS);
    return () => clearTimeout(timer);
  }, [walk, ride, hasMap, routePoints, feed]);
  const isNew = fresh.freshM >= LEAST_NEW_M;

  if (!walk) {
    return (
      <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
        <BackHeader title="Walk" />
        <EmptyState text="Walk not found" />
      </View>
    );
  }

  const isOwn = walk.source === 'app';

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
      setSheet(null);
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

  const withStops = { name: 'With stops', value: formatWalkClock(walk.elapsedMs) };
  const steps = { name: 'Steps', value: formatWalkSteps(walk.steps, walk.distanceM, walk.stepsCounted) };
  // Calories stay out until its owner says it was a walk.
  const calories = ride || walk.caloriesKcal === null ? { name: 'Calories', value: '–', spoken: 'not known' } : { name: 'Calories', value: `~${Math.round(walk.caloriesKcal)}` };
  const detail = `${dayWord(walk.dateKey, today)}, ${formatTime12h(walk.startedAt)}${!isOwn && walk.sourceApp ? `, ${walk.sourceApp}` : ''}`;
  const look = mapLook(mode, colors);

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <BackHeader title={walk.title} detail={detail}>
        {isOwn ? (
          <HeaderIcon
            label="Rename walk"
            onPress={() => {
              setTitleInput(walk.title);
              setSheet('rename');
            }}
          >
            <MaterialSymbol name="edit" color={colors.ink} size={23} />
          </HeaderIcon>
        ) : null}
        <HeaderIcon label="Share walk" onPress={() => setSheet('share')}>
          <Share2 size={22} color={colors.ink} strokeWidth={2} />
        </HeaderIcon>
      </BackHeader>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}>
        {saved ? <Saved steps={walk.steps} word={walk.dateKey === today && walk.steps > 0 ? goalWord(data.days.steps[today] ?? 0, data.settings.dailyStepTarget) : ''} /> : null}

        {hasMap || isReading ? (
          <View style={[styles.map, { backgroundColor: look.land }]}>
            {hasMap ? (
              <WalkMap ref={mapRef} points={routePoints} showEndpoints spot={spot} fresh={isNew ? fresh.lines : undefined} kilometres={kilometres} style={StyleSheet.absoluteFill} />
            ) : null}
            {isNew ? (
              <View pointerEvents="none" style={[styles.new, { backgroundColor: look.under }]}>
                <View style={[styles.newMark, { backgroundColor: look.fresh }]} />
                <T maxFontSizeMultiplier={1.2} style={styles.newText}>
                  {`${(fresh.freshM / 1000).toFixed(1)} km new to you`}
                </T>
              </View>
            ) : null}
          </View>
        ) : null}

        {ride ? <RideRow onWalk={() => void handleConfirmWalk()} /> : null}
        <Total distanceM={walk.distanceM} movingMs={walk.movingMs} hasMap={hasMap || isReading} />

        {hasMap && summary ? (
          <>
            <View style={styles.along}>
              <AlongCard
                way={way}
                ride={ride}
                pace={walk.avgPaceSecPerKm}
                climbM={summary.elevationGainM}
                usual={ride ? null : usual}
                splits={summary.splits}
                picked={picked}
                onPick={setPicked}
              />
            </View>
            <Tiles facts={[withStops, steps, calories]} />
          </>
        ) : isReading ? null : (
          <>
            <Tiles facts={[ride ? { name: 'Speed', value: walk.avgPaceSecPerKm ? (3600 / walk.avgPaceSecPerKm).toFixed(1) : '–', unit: 'km/h' } : { name: 'Pace, a km', value: paceClock(walk.avgPaceSecPerKm) }, withStops]} ends="none" />
            <Tiles facts={[steps, calories]} />
            <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.why}>
              {isOwn ? 'No GPS on this walk, so no route.' : `Recorded by ${walk.sourceApp ?? 'another app'}, without a route.`}
            </T>
          </>
        )}

        {isOwn ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete walk" onPress={handleDelete} style={({ pressed }) => [styles.delete, { opacity: pressed ? 0.6 : 1 }]}>
            <Trash2 size={21} color={colors.miss} strokeWidth={2} />
            <T maxFontSizeMultiplier={1.3} color={colors.miss} style={styles.deleteName}>
              Delete walk
            </T>
          </Pressable>
        ) : null}
      </ScrollView>

      <Sheet visible={sheet === 'rename'} onClose={() => setSheet(null)} title="Rename walk">
        <View style={{ gap: SPACE.lg }}>
          <Field label="Title" value={titleInput} onChangeText={setTitleInput} placeholder="Morning walk" />
          <Button label="Save title" onPress={() => void handleRename()} />
        </View>
      </Sheet>
      <ShareSheet visible={sheet === 'share'} walk={walk} route={routePoints} map={mapRef} onClose={() => setSheet(null)} />
    </View>
  );
}

/** Right after Finish: it is kept, and what it did for the day. */
function Saved({ steps, word }: { steps: number; word: string }) {
  const tint = useTint();
  return (
    <View accessible accessibilityLiveRegion="polite" style={[styles.saved, { backgroundColor: tint.tone }]}>
      <T maxFontSizeMultiplier={1.3} color={tint.onTone} style={styles.savedWord}>
        Saved
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3} color={tint.onTone} style={styles.savedSteps}>
        {[steps > 0 ? `+${formatNumber(steps)} steps` : '', word].filter(Boolean).join(', ')}
      </T>
    </View>
  );
}

function Total({ distanceM, movingMs, hasMap }: { distanceM: number; movingMs: number; hasMap: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const room = useCardWidth() - 2 * GUTTER;
  const [far, time] = [(distanceM / 1000).toFixed(2), formatWalkClock(movingMs)];
  const fits = Math.min(1, fitOf([[{ text: far, size: 54 }, { text: ' km   ', size: 20 }, { text: time, size: 44 }]], room));
  const face = (size: number) => ({ color: colors.ink, fontSize: size * fits, lineHeight: 58 * fits, letterSpacing: -0.042 * size * fits });
  return (
    <View style={[styles.total, hasMap ? styles.under : styles.alone, { backgroundColor: tint.stage }]}>
      <Text accessible accessibilityLabel={`Distance: ${far} km`} allowFontScaling={false} numberOfLines={1} style={[styles.number, face(54)]}>
        {far}
        <Text style={{ fontSize: 20 * fits, fontWeight: '500', letterSpacing: 0 }}>{' km'}</Text>
      </Text>
      <Text accessible accessibilityLabel={`Moving time: ${time}`} allowFontScaling={false} numberOfLines={1} style={[styles.number, face(44)]}>
        {time}
      </Text>
    </View>
  );
}

function RideRow({ onWalk }: { onWalk: () => void }) {
  const { colors, surfaces } = useTheme();
  const quiet = quietLook(colors);
  return (
    <View style={[styles.ride, { backgroundColor: surfaces.card }]}>
      <View style={styles.fill}>
        <T maxFontSizeMultiplier={1.3} style={styles.rideName}>
          Looks like a ride
        </T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.rideText}>
          Not counted as walking
        </T>
      </View>
      <Pressable accessibilityRole="button" onPress={onWalk} style={({ pressed }) => [styles.rideButton, { backgroundColor: quiet.fill, opacity: pressed ? 0.7 : 1 }]}>
        <T maxFontSizeMultiplier={1.2} color={quiet.ink} style={styles.rideAct}>
          It was a walk
        </T>
      </Pressable>
    </View>
  );
}

const top = { borderTopLeftRadius: RADIUS.ribbon, borderTopRightRadius: RADIUS.ribbon };
const styles = StyleSheet.create({
  fill: { flex: 1 },
  saved: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md, marginHorizontal: SPACE.lg, marginBottom: SPACE.sm, paddingHorizontal: SPACE.xl, paddingVertical: SPACE.sm, borderRadius: RADIUS.group },
  savedWord: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  savedSteps: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  map: { height: MAP, marginHorizontal: SPACE.lg, overflow: 'hidden', ...top, borderBottomLeftRadius: RADIUS.sm, borderBottomRightRadius: RADIUS.sm },
  // Above, so that it never covers the map's credit.
  new: { position: 'absolute', left: SPACE.lg, top: 14, minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: SPACE.xs, borderRadius: RADIUS.md },
  newMark: { width: 18, height: 5, borderRadius: RADIUS.pill },
  newText: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  ride: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginHorizontal: SPACE.lg, marginTop: JOINT, paddingVertical: SPACE.sm, paddingLeft: SPACE.xl, paddingRight: 10, borderRadius: RADIUS.sm },
  rideName: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  rideText: { fontSize: 14, lineHeight: 19 },
  rideButton: { minHeight: 52, paddingHorizontal: 18, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  rideAct: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  total: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginHorizontal: SPACE.lg, paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: 10 },
  under: { marginTop: JOINT, borderTopLeftRadius: RADIUS.sm, borderTopRightRadius: RADIUS.sm, borderBottomLeftRadius: RADIUS.ribbon, borderBottomRightRadius: RADIUS.ribbon },
  alone: { ...top, borderBottomLeftRadius: RADIUS.sm, borderBottomRightRadius: RADIUS.sm },
  number: { fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  along: { paddingTop: SPACE.sm },
  why: { paddingHorizontal: GUTTER, paddingTop: SPACE.lg, fontSize: 15, lineHeight: 21 },
  delete: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, marginHorizontal: SPACE.lg, marginTop: 14 },
  deleteName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
});
