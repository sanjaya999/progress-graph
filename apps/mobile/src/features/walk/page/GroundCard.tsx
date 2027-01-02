/**
 * "Your ground": every walk drawn over the others, so that a street walked often is bright. A tap
 * picks a walk, and a dot goes along it again. It is drawn on the phone and never leaves it.
 */
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Figure, RangeRow, useCardWidth } from '../../../components/graph/GraphCard';
import { T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { glide, motionOff } from '../../../lib/motion';
import { useTheme, useTint } from '../../../lib/theme';
import { quietOn } from '../../../lib/tint';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../../lib/tokens';
import { fitGround, groundFacts, groundLayers, groundPath, groundWords, pickWalk, rangeStart, tripOf } from '../../../lib/walk/ground';
import type { GroundFit, GroundPlace, GroundRange, GroundWalk } from '../../../lib/walk/ground';
import { formatTime12h, formatWalkClock } from '../../../lib/walk/math';
import type { WalkRecord } from '../../../lib/walk/types';
import { dayWord, paceClock } from '../../../lib/walk/view';
import { Tiles } from '../Tiles';

const HEIGHT = 388;
const RANGES: ReadonlyArray<{ value: GroundRange; label: string; spoken: string }> = [
  { value: 'week', label: 'Week', spoken: 'Your ground this week' },
  { value: 'month', label: 'Month', spoken: 'Your ground in 30 days' },
  { value: 'all', label: 'All', spoken: 'All your ground' },
];
const DOT = 20;
/** How strongly the other walks show beside a chosen one. */
const DIMMED = 0.45;
/** Critically damped and slow: about three seconds for a whole walk. */
const STROLL = { stiffness: 4, damping: 4, mass: 1, useNativeDriver: true } as const;

export const GroundCard = memo(function GroundCard({ places, feed, today, onOpen }: {
  /** Undefined until it is worked out. */
  places: GroundPlace[] | undefined;
  feed: readonly WalkRecord[];
  today: string;
  onOpen: (id: string) => void;
}) {
  const { colors } = useTheme();
  const tint = useTint();
  const width = useCardWidth();
  const [range, setRange] = useState<GroundRange>('all');
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);

  const place = places?.[Math.min(at, places.length - 1)];
  const fit = useMemo(() => (place ? fitGround(place.box, width) : null), [place, width]);
  const from = rangeStart(range, today);
  const inside = useMemo(() => place?.walks.filter((walk) => walk.dateKey >= from) ?? [], [place, from]);
  const older = useMemo(() => place?.walks.filter((walk) => walk.dateKey < from) ?? [], [place, from]);
  const facts = useMemo(() => groundFacts(feed, range, today), [feed, range, today]);
  const picked = inside.find((walk) => walk.id === chosen) ?? null;
  const record = picked ? (feed.find((walk) => walk.id === picked.id) ?? null) : null;

  const choose = (id: string | null) => {
    if (id) haptics.select();
    setChosen(id);
  };
  const hop = (by: number) => choose(inside[(inside.findIndex((walk) => walk.id === chosen) + by + inside.length) % inside.length].id);

  const heading = (
    <View style={styles.head}>
      <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
        Your ground
      </T>
      {place ? (
        <RangeRow
          options={RANGES}
          value={range}
          onChange={(next) => {
            setRange(next);
            setChosen(null);
          }}
          color={tint.tone}
        />
      ) : null}
    </View>
  );

  if (!place || !fit) {
    return (
      <>
        {heading}
        <View style={[styles.card, { backgroundColor: tint.stage }]}>
          <Paper width={width} />
          {places ? <Invitation width={width} /> : null}
        </View>
      </>
    );
  }

  const words = groundWords(place, range, today, picked);
  const quiet = quietOn(tint.stage, colors);
  const count = places?.length ?? 1;
  return (
    <>
      {heading}
      <View style={[styles.card, { backgroundColor: tint.stage }]}>
        <Paper width={width} />
        <Ground walks={inside} older={older} fit={fit} width={width} isDimmed={picked !== null} />
        {picked ? <Stroll key={picked.id} walk={picked} fit={fit} width={width} /> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${inside.length} ${inside.length === 1 ? 'walk' : 'walks'} drawn over each other. ${words.figure} ${words.unit}, ${words.beside}`}
          accessibilityHint="Picks a walk"
          onPress={({ nativeEvent: { locationX, locationY } }) => choose(pickWalk(inside, fit, [locationX, locationY], chosen))}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={styles.headline}>
          <Figure size={54}>{words.figure}</Figure>
          <View style={styles.fill}>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} style={styles.unit}>
              {words.unit}
            </T>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} color={tint.tone} style={styles.beside}>
              {words.beside}
            </T>
          </View>
        </View>
        {inside.length === 0 ? (
          <T maxFontSizeMultiplier={1.2} color={quiet} style={styles.none}>
            {range === 'week' ? 'No walk this week yet' : 'No walk in 30 days'}
          </T>
        ) : null}
        {count > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Place ${Math.min(at, count - 1) + 1} of ${count}. Show the next one`}
            onPress={() => {
              haptics.select();
              setAt((Math.min(at, count - 1) + 1) % count);
              setChosen(null);
            }}
            style={({ pressed }) => [styles.place, { opacity: pressed ? 0.6 : 1 }]}
          >
            <T maxFontSizeMultiplier={1.15} color={tint.tone} style={styles.placeName}>
              {`Place ${Math.min(at, count - 1) + 1} of ${count}`}
            </T>
            <ChevronRight size={18} color={tint.tone} strokeWidth={2.2} />
          </Pressable>
        ) : null}
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={styles.legend}>
          <T allowFontScaling={false} color={quiet} style={styles.legendName}>Once</T>
          {[0.34, 0.62, 1].map((opacity) => (
            <View key={opacity} style={[styles.mark, { backgroundColor: tint.tone, opacity }]} />
          ))}
          <T allowFontScaling={false} color={quiet} style={styles.legendName}>Often</T>
        </View>
      </View>
      {picked && record ? (
        <Chosen walk={record} today={today} onClose={() => choose(null)} onEarlier={() => hop(-1)} onLater={() => hop(1)} onOpen={() => onOpen(record.id)} />
      ) : (
        <Tiles facts={facts} />
      )}
    </>
  );
});

const Paper = memo(function Paper({ width }: { width: number }) {
  const { colors } = useTheme();
  const lines = (to: number, from: number) => Array.from({ length: Math.floor((to - from) / 36) + 1 }, (_, index) => from + index * 36);
  return (
    <Svg width={width} height={HEIGHT} style={StyleSheet.absoluteFill}>
      <Path d={lines(HEIGHT, 36).map((y) => `M0 ${y}H${width}`).join('') + lines(width, 32).map((x) => `M${x} 0V${HEIGHT}`).join('')} stroke={colors.ink} strokeOpacity={0.07} />
    </Svg>
  );
});

/** The walks, drawn once: choosing one only fades this, on the native driver. */
const Ground = memo(function Ground({ walks, older, fit, width, isDimmed }: { walks: readonly GroundWalk[]; older: readonly GroundWalk[]; fit: GroundFit; width: number; isDimmed: boolean }) {
  const { tone } = useTint();
  const layers = useMemo(() => groundLayers(walks, fit), [walks, fit]);
  const faint = useMemo(() => groundPath(older, fit), [older, fit]);
  const [shown] = useState(() => new Animated.Value(1));
  useEffect(() => glide(shown, isDimmed ? DIMMED : 1), [shown, isDimmed]);
  const line = { fill: 'none', stroke: tone, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: shown }]}>
      <Svg width={width} height={HEIGHT}>
        {faint ? <Path d={faint} {...line} strokeWidth={2.5} strokeOpacity={0.24} /> : null}
        {layers.map((path, index) => (
          <Path key={index} d={path} {...line} strokeWidth={5} strokeOpacity={0.34} />
        ))}
      </Svg>
    </Animated.View>
  );
});

/** One walk in ink, with a dot that walks it once more. */
function Stroll({ walk, fit, width }: { walk: GroundWalk; fit: GroundFit; width: number }) {
  const { colors } = useTheme();
  const tint = useTint();
  const path = useMemo(() => groundPath([walk], fit), [walk, fit]);
  const trip = useMemo(() => tripOf(walk, fit), [walk, fit]);
  const way = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motionOff()) {
      way.setValue(1);
      return;
    }
    const animation = Animated.spring(way, { ...STROLL, toValue: 1 });
    animation.start();
    return () => animation.stop();
  }, [way]);
  const along = (outputRange: number[]) => way.interpolate({ inputRange: trip.at, outputRange: outputRange.map((value) => value - DOT / 2), extrapolate: 'clamp' });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={HEIGHT}>
        <Path d={path} fill="none" stroke={tint.stage} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
        <Path d={path} fill="none" stroke={colors.ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Animated.View style={[styles.dot, { backgroundColor: colors.ink, borderColor: tint.stage, transform: [{ translateX: along(trip.x) }, { translateY: along(trip.y) }] }]} />
    </View>
  );
}

/** Before the first walk. */
function Invitation({ width }: { width: number }) {
  const { colors } = useTheme();
  const tint = useTint();
  const scale = width / 358;
  return (
    <>
      <Svg width={width} height={HEIGHT} viewBox={`0 0 358 ${Math.round(HEIGHT / scale)}`} style={StyleSheet.absoluteFill}>
        <Path d="M176 322C176 262 96 276 92 218S150 158 196 176 262 214 276 150" fill="none" stroke={tint.tone} strokeOpacity={0.8} strokeWidth={4} strokeLinecap="round" strokeDasharray="0.1 11" />
        <Path d="M164 322a12 12 0 1 0 24 0a12 12 0 1 0 -24 0" fill={colors.ink} stroke={tint.stage} strokeWidth={4} />
      </Svg>
      <View style={styles.invitation}>
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.15} style={styles.invite}>
          Every street you walk stays here
        </T>
        <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.beside}>
          Walk it again and it gets brighter.
        </T>
      </View>
    </>
  );
}

function Chosen({ walk, today, onClose, onEarlier, onLater, onOpen }: { walk: WalkRecord; today: string; onClose: () => void; onEarlier: () => void; onLater: () => void; onOpen: () => void }) {
  const { colors, surfaces } = useTheme();
  const facts = [[(walk.distanceM / 1000).toFixed(2), 'km'], [formatWalkClock(walk.movingMs), 'time'], [paceClock(walk.avgPaceSecPerKm), 'a km']];
  return (
    <View style={[styles.chosen, { backgroundColor: surfaces.card }]}>
      <View style={styles.line}>
        <View accessibilityLiveRegion="polite" style={styles.fill}>
          <T numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title}>
            {walk.title}
          </T>
          <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.date}>
            {`${dayWord(walk.dateKey, today)}, ${formatTime12h(walk.startedAt)}`}
          </T>
        </View>
        <Round label="Close this walk" onPress={onClose}>
          <X size={22} color={colors.ink} strokeWidth={2.2} />
        </Round>
      </View>
      <View style={styles.facts}>
        {facts.map(([value, unit]) => (
          <T key={unit} maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.date}>
            <T maxFontSizeMultiplier={1.2} style={styles.fact}>{value}</T>
            {` ${unit}`}
          </T>
        ))}
      </View>
      <View style={[styles.line, styles.steps]}>
        <Round label="Earlier walk" onPress={onEarlier}>
          <ChevronLeft size={22} color={colors.ink} strokeWidth={2.2} />
        </Round>
        <Round label="Later walk" onPress={onLater}>
          <ChevronRight size={22} color={colors.ink} strokeWidth={2.2} />
        </Round>
        <View style={styles.fill} />
        <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.open, { opacity: pressed ? 0.6 : 1 }]}>
          <T maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.openName}>
            Open walk
          </T>
        </Pressable>
      </View>
    </View>
  );
}

const Round = ({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, { opacity: pressed ? 0.6 : 1 }]}>
    {children}
  </Pressable>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingTop: 24, paddingBottom: SPACE.xs, paddingLeft: GUTTER, paddingRight: SPACE.sm },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  card: {
    height: HEIGHT,
    marginHorizontal: SPACE.lg,
    overflow: 'hidden',
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  headline: { position: 'absolute', left: GUTTER, right: SPACE.md, top: 14, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  unit: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  beside: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  none: { position: 'absolute', left: 0, right: 0, top: 210, textAlign: 'center', fontSize: 15, lineHeight: 20 },
  place: { position: 'absolute', left: SPACE.sm, bottom: 0, height: 48, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: SPACE.md },
  placeName: { fontSize: 14, lineHeight: 19, fontWeight: '700' },
  legend: { position: 'absolute', right: GUTTER, bottom: 15, flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendName: { fontSize: 13, lineHeight: 18 },
  mark: { width: 18, height: 5, borderRadius: RADIUS.pill },
  dot: { position: 'absolute', left: 0, top: 0, width: DOT, height: DOT, borderRadius: RADIUS.pill, borderWidth: 4 },
  invitation: { position: 'absolute', left: GUTTER, right: GUTTER, top: GUTTER },
  invite: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  chosen: {
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.sm,
    paddingLeft: GUTTER,
    paddingRight: SPACE.sm,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  line: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  date: { fontSize: 15, lineHeight: 26 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22, paddingTop: SPACE.xs },
  fact: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  steps: { marginLeft: -SPACE.md },
  round: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  open: { height: 48, paddingHorizontal: SPACE.md, justifyContent: 'center' },
  openName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
});
