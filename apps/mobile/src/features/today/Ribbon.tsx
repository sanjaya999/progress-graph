/**
 * Today's graph on its blue ribbon. It scrolls up with the page as one piece, then its foot stays at
 * the top with a small copy of the graph. Everything that follows the scroll is a transform or an
 * opacity on the native driver, so nothing is laid out or drawn again while the page moves.
 */
import { router } from 'expo-router';
import { MessageCircle } from 'lucide-react-native';
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { TextStyle } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import { useChartTouch } from '../../components/charts';
import { SLIDE_SPRING } from '../../components/SlidingPill';
import { Avatar, T } from '../../components/ui';
import type { Analytics } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { leadSign } from '../../lib/chartGeometry';
import type { LeadSign } from '../../lib/chartGeometry';
import { formatNumber, fullDate, shortDate, weekdayShort } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { useSocialBadge, useSocialStatus } from '../../lib/social';
import { useTheme } from '../../lib/theme';
import {
  PLOT_BOTTOM,
  RIBBON_HEIGHT,
  RIBBON_STATUS_BAR,
  RIBBON_TRAVEL,
  SMALL,
  buildTodayGraph,
  clearOfTags,
  gainLabel,
  racedGhost,
  restingTags,
} from '../../lib/todayGraph';
import type { GraphRange, TodayGraph } from '../../lib/todayGraph';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import { useSyncLine } from '../SyncStatusStrip';

const RANGES: ReadonlyArray<{ value: GraphRange; label: string; spoken: string }> = [
  { value: '7d', label: '7D', spoken: '7 days' },
  { value: '30d', label: '30D', spoken: '30 days' },
  { value: '90d', label: '90D', spoken: '90 days' },
  { value: 'all', label: 'All', spoken: 'All time' },
];

/** The part of the ribbon the curves are drawn in, with room for dots on its edges. */
const PLOT = { top: 170, height: 276 } as const;
const HEAD = 19;
const GHOST_HEAD = 12;
/** How strongly the days after the chosen one still show. */
const LATER = 0.28;

const count = (value: number) => formatNumber(Math.round(value));

/** Where the ribbon stands: its controls can be pressed, it is on its way, or only its foot is left. */
export type Fold = 'open' | 'moving' | 'folded';
export const foldAt = (scroll: number): Fold =>
  scroll < RIBBON_TRAVEL * 0.5 ? 'open' : scroll < RIBBON_TRAVEL * 0.95 ? 'moving' : 'folded';

interface RibbonProps {
  data: Analytics | undefined;
  /** `data` belongs to the previous range while the new one loads. */
  placeholder: boolean;
  today: string;
  range: GraphRange;
  onRange: (range: GraphRange) => void;
  /** Points from answers the scores in `data` do not hold yet. */
  unsent: number;
  answeredToday: boolean;
  streakDays: number;
  width: number;
  /** The phone's status bar. */
  inset: number;
  scrollY: Animated.Value;
  fold: Fold;
  onUnfold: () => void;
}

export interface RibbonHandle {
  /** Back to today, if a past day is chosen. */
  clearDay: () => void;
}

export const ribbonHeight = (inset: number) => RIBBON_HEIGHT - RIBBON_STATUS_BAR + inset;

export const Ribbon = memo(forwardRef<RibbonHandle, RibbonProps>(function Ribbon({
  data,
  placeholder,
  today,
  range,
  onRange,
  unsent,
  answeredToday,
  streakDays,
  width,
  inset,
  scrollY,
  fold,
  onUnfold,
}, ref) {
  const { colors } = useTheme();
  const [ghostOn, setGhostOn] = useState(false);
  const [selection, setSelection] = useState<{ data: Analytics | undefined; index: number | null }>({ data, index: null });
  // Derived instead of reset in an effect, so new data never renders with an old day chosen.
  const selected = selection.data === data && fold === 'open' ? selection.index : null;

  // The curve on screen keeps its own range until the new one arrives.
  const drawn = useRef(range);
  if (!placeholder) drawn.current = range;
  const shownRange = drawn.current;

  // Judged on the graph shown, so the ghost stays up while the next range loads.
  const ghostReady = data?.ghost?.available === true;
  const racing = ghostOn && ghostReady;
  const you = useMemo(() => {
    const values = (data?.points ?? []).map((point) => point.index);
    if (values.length) values[values.length - 1] += unsent;
    return values;
  }, [data, unsent]);
  const ghost = useMemo(
    () => (racing && data?.ghost?.available ? racedGhost(data.ghost.points, data.ghost.summary.comparedOffset, answeredToday) : null),
    [racing, data, answeredToday],
  );
  const graph = useMemo(
    () => (you.length ? buildTodayGraph({ you, ghost, range: shownRange, width }) : null),
    [you, ghost, shownRange, width],
  );

  const last = you.length - 1;
  const at = selected === null ? last : Math.min(selected, last);
  const picked = at < last;
  const mine = you[at] ?? 100;
  const theirs = ghost?.[at] ?? null;
  const lead = mine - (theirs ?? 100);
  const behind = lead < 0;
  const accent = behind ? colors.miss : colors.primary;
  const dateKey = data?.points[at]?.periodKey ?? today;
  const first = data?.points[0]?.periodKey;
  const figure = !graph ? '—' : count(theirs === null ? mine : Math.abs(lead));
  const long = figure.length > 4;
  const beside = !graph
    ? ''
    : theirs !== null
      ? behind
        ? 'behind your ghost'
        : 'ahead of your ghost'
      : gainLabel(mine - 100, shownRange, picked && first ? shortDate(first) : null, count);

  const latest = useRef({ data, you, ghost });
  latest.current = { data, you, ghost };
  const previous = useRef<{ index: number | null; sign: LeadSign }>({ index: null, sign: 0 });
  const onSelect = useCallback((index: number | null) => {
    const { data: shown, you: values, ghost: raced } = latest.current;
    setSelection({ data: shown, index });
    const sign = index === null || !raced ? 0 : leadSign(values[index], raced[index]);
    const flipped = sign !== 0 && previous.current.sign !== 0 && sign !== previous.current.sign;
    if (index !== null && (previous.current.index === null || flipped)) haptics.tap();
    previous.current = { index, sign: index === null ? 0 : sign || previous.current.sign };
  }, []);
  const clearDay = useCallback(() => {
    setSelection((current) => (current.index === null ? current : { ...current, index: null }));
    previous.current = { index: null, sign: 0 };
  }, []);
  useImperativeHandle(ref, () => ({ clearDay }), [clearDay]);

  const motion = useMemo(() => {
    const fade = (from: number, to: number, [before, after]: [number, number]) =>
      scrollY.interpolate({
        inputRange: [RIBBON_TRAVEL * from, RIBBON_TRAVEL * to],
        outputRange: [before, after],
        extrapolate: 'clamp',
      });
    return {
      /** Keeps its place on the screen while the ribbon travels. */
      still: scrollY.interpolate({ inputRange: [0, RIBBON_TRAVEL], outputRange: [0, RIBBON_TRAVEL], extrapolate: 'clamp' }),
      stay: scrollY.interpolate({
        inputRange: [0, RIBBON_TRAVEL, RIBBON_TRAVEL + 1],
        outputRange: [0, 0, 1],
        extrapolateLeft: 'clamp',
      }),
      controls: fade(0.3, 0.5, [1, 0]),
      graph: fade(0.55, 0.9, [1, 0]),
      small: fade(0.52, 0.8, [0, 1]),
    };
  }, [scrollY]);

  /** Once faded, the graph and its controls take no touch and are not read out. */
  const live = {
    pointerEvents: fold === 'open' ? 'auto' : 'none',
    importantForAccessibility: fold === 'open' ? 'auto' : 'no-hide-descendants',
    accessibilityElementsHidden: fold !== 'open',
  } as const;

  const [miss] = useState(() => new Animated.Value(behind ? 1 : 0));
  useEffect(() => {
    const animation = Animated.spring(miss, { ...SLIDE_SPRING, toValue: behind ? 1 : 0 });
    animation.start();
    return () => animation.stop();
  }, [miss, behind]);

  return (
    <Animated.View
      style={[
        styles.ribbon,
        { height: ribbonHeight(inset), backgroundColor: colors.stage, transform: [{ translateY: motion.stay }] },
      ]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.missStage, opacity: miss }]} />
      <View style={[styles.stage, { top: inset - RIBBON_STATUS_BAR }]}>
        <Animated.View {...live} style={[StyleSheet.absoluteFill, { opacity: motion.graph }]}>
          {graph ? (
            <Plot
              graph={graph}
              you={you}
              ghost={ghost}
              at={at}
              picked={picked}
              today={today}
              range={shownRange}
              dateKeys={data?.points ?? []}
              accent={accent}
              ring={behind ? colors.missStage : colors.stage}
              dates={motion.controls}
              onSelect={onSelect}
            />
          ) : null}
          <View pointerEvents="none" style={styles.headline}>
            <Figure size={figureSize(figure)}>{figure}</Figure>
            <T numberOfLines={2} maxFontSizeMultiplier={1.15} color={accent} style={styles.beside}>
              {beside}
            </T>
          </View>
          <Header date={fullDate(dateKey)} streakDays={picked ? 0 : streakDays} accent={accent} />
        </Animated.View>

        <Animated.View {...live} style={[styles.controls, { opacity: motion.controls }]}>
          <View accessibilityRole="radiogroup" style={styles.ranges}>
            {RANGES.map(({ value, label, spoken }) => {
              const on = value === range;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={spoken}
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    haptics.select();
                    clearDay();
                    onRange(value);
                  }}
                  style={styles.range}
                >
                  <T maxFontSizeMultiplier={1.2} color={on ? colors.ink : colors.ink2} style={[styles.small14, { fontWeight: on ? '700' : '500' }]}>
                    {label}
                  </T>
                  <View style={[styles.mark, { backgroundColor: on ? accent : 'transparent' }]} />
                </Pressable>
              );
            })}
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Ghost"
            accessibilityHint="Compares you with the days before"
            accessibilityState={{ checked: racing, disabled: !ghostReady }}
            disabled={!ghostReady}
            onPress={() => {
              haptics.select();
              setGhostOn(!ghostOn);
            }}
            hitSlop={6}
            style={[
              styles.ghost,
              {
                borderColor: racing ? colors.ink : colors.ink3,
                backgroundColor: racing ? colors.ink : 'transparent',
                opacity: ghostReady ? 1 : 0.45,
              },
            ]}
          >
            <Svg width={18} height={6}>
              <Path d="M2 3H16" stroke={racing ? colors.canvas : colors.ink} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="0.5 4.5" />
            </Svg>
            <T maxFontSizeMultiplier={1.2} color={racing ? colors.canvas : colors.ink} style={[styles.small14, styles.medium]}>
              Ghost
            </T>
          </Pressable>
        </Animated.View>

        {graph ? (
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={[StyleSheet.absoluteFill, { opacity: motion.small }]}
          >
            <View style={styles.smallHeadline}>
              <Figure size={long ? 30 : 36}>{figure}</Figure>
              <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={accent} style={[styles.smallBeside, long && styles.smallBesideLong]}>
                {beside}
              </T>
            </View>
            <SmallGraph small={graph.small} accent={accent} />
          </Animated.View>
        ) : null}
      </View>
      {/* The headline passes beneath the clock instead of through it. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.statusBar, { height: inset, backgroundColor: colors.stage, transform: [{ translateY: motion.still }] }]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.missStage, opacity: miss }]} />
      </Animated.View>
      {fold === 'folded' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Open the graph, ${figure} ${beside}`} onPress={onUnfold} style={styles.unfold} />
      ) : null}
    </Animated.View>
  );
}));

/** Long numbers get smaller type, so the words beside them keep their place. */
const figureSize = (text: string) => (text.length <= 4 ? 76 : text.length <= 5 ? 62 : 50);

function Figure({ size, children }: { size: number; children: string }) {
  const { colors } = useTheme();
  const face: TextStyle = { fontSize: size, lineHeight: Math.round(size * 1.1), letterSpacing: -0.045 * size, color: colors.ink };
  return (
    <Text allowFontScaling={false} style={[styles.figure, face]}>
      {children}
    </Text>
  );
}

const Header = memo(function Header({ date, streakDays, accent }: { date: string; streakDays: number; accent: string }) {
  const { colors } = useTheme();
  const { account } = useAuth();
  const social = useSocialStatus();
  const badge = useSocialBadge();
  const sync = useSyncLine();
  return (
    <View style={styles.header}>
      <View style={styles.date}>
        <T accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.day, styles.medium]}>
          {date}
        </T>
        {sync ? (
          <T
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            accessibilityLiveRegion="polite"
            accessibilityRole={sync.onPress ? 'button' : undefined}
            onPress={sync.onPress}
            color={sync.failed ? colors.miss : colors.ink2}
            style={[styles.small14, styles.shrink]}
          >
            {sync.text}
          </T>
        ) : streakDays > 0 ? (
          <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={colors.ink2} style={[styles.small14, styles.shrink]}>
            {`${formatNumber(streakDays)} day streak`}
          </T>
        ) : null}
      </View>
      {social.state === 'off' ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={badge ? `All chats, ${badge} new` : 'All chats'}
          onPress={() => router.push('/chats')}
          style={({ pressed }) => [styles.headerButton, { opacity: pressed ? 0.6 : 1 }]}
        >
          <MessageCircle size={23} color={colors.ink} strokeWidth={1.9} />
          {badge ? <View style={[styles.badge, { backgroundColor: accent }]} /> : null}
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Profile and settings"
        onPress={() => router.push('/profile')}
        style={({ pressed }) => [styles.headerButton, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Avatar name={account?.name} uri={account?.avatarUrl} size={30} strong />
      </Pressable>
    </View>
  );
});

function Plot({
  graph,
  you,
  ghost,
  at,
  picked,
  today,
  range,
  dateKeys,
  accent,
  ring,
  dates,
  onSelect,
}: {
  graph: TodayGraph;
  you: readonly number[];
  ghost: ReadonlyArray<number | null> | null;
  at: number;
  picked: boolean;
  today: string;
  range: GraphRange;
  dateKeys: ReadonlyArray<{ periodKey: string }>;
  accent: string;
  /** The ribbon's color, which rings the dots. */
  ring: string;
  dates: Animated.AnimatedInterpolation<number>;
  onSelect: (index: number | null) => void;
}) {
  const { colors } = useTheme();
  const { count: days, width, left, right, numbers, x, y, target } = graph;
  const slot = days > 1 ? (right - left) / (days - 1) : right - left;
  const touch = useChartTouch(days, slot * days, picked ? at : null, onSelect, left - slot / 2);

  const mine = you[at];
  const theirs = ghost?.[at] ?? null;
  const px = x(at);
  const resting = !picked && theirs !== null ? restingTags(graph, mine, theirs) : null;
  const clear = (level: number) => clearOfTags(level, resting);
  const now = you[you.length - 1];
  const high = Math.min(y(mine), theirs === null ? Infinity : y(theirs));
  const low = Math.max(y(mine), theirs === null ? -Infinity : y(theirs));
  const leading = theirs === null || mine >= theirs;
  const spoken = `${fullDate(dateKeys[at]?.periodKey ?? today)}. You ${count(mine)}${theirs === null ? '' : `, ghost ${count(theirs)}`}. ${count(target - now)} more to reach ${count(target)}`;
  const top = (value: number) => value - PLOT.top;
  /** The lower label of a chosen day reaches down to the dates when the curves are low. */
  const underPair = (stop: number) => picked && theirs !== null && low > PLOT_BOTTOM - 24 && stop > px - 45 && stop < px + 100;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken} style={styles.plot} {...touch}>
      {/* Touches go to this box, so a finger's place is measured from the ribbon's edge. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Paper paths={graph.paths} width={width} accent={accent} />
        <View style={[StyleSheet.absoluteFill, { opacity: picked ? LATER : 0 }]}>
          <Curves graph={graph} width={width} ring={ring} accent={accent} later />
        </View>
        {/* The days up to the chosen one: the same drawing at full strength, cut off there. */}
        <View style={[styles.cut, { width: picked ? px : width }]}>
          <Curves graph={graph} width={width} ring={ring} accent={accent} />
        </View>

        {graph.levels.filter((level) => level.labelled && clear(level.y)).map((level) => (
          <PlotText key={level.value} style={{ left: numbers, top: top(level.y) - 8 }}>
            {count(level.value)}
          </PlotText>
        ))}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: dates }]}>
          {graph.stops.filter((stop) => stop.x > 30 && !underPair(stop.x)).map((stop) => {
            const key = dateKeys[stop.index]?.periodKey;
            if (!key) return null;
            return (
              <PlotText key={stop.index} style={[styles.stop, { left: stop.x - 30 }]}>
                {range === '7d' ? weekdayShort(key) : key === today ? 'Today' : shortDate(key)}
              </PlotText>
            );
          })}
        </Animated.View>
        <PlotText
          color={accent}
          style={[styles.target, { top: top(y(target)) - 22 }, graph.targetSide === 'left' ? { left: GUTTER } : { right: width - right + SPACE.sm }]}
        >
          {`${count(target - now)} more to reach ${count(target)}`}
        </PlotText>
        {clear(y(target)) ? (
          <PlotText color={accent} style={[styles.targetNumber, { left: numbers, top: top(y(target)) - 9 }]}>
            {count(target)}
          </PlotText>
        ) : null}

        {theirs === null ? null : (
          <View style={[styles.ghostHead, { borderColor: colors.ink, backgroundColor: ring, left: px - GHOST_HEAD / 2, top: top(y(theirs)) - GHOST_HEAD / 2 }]} />
        )}
        <View style={[styles.head, { borderColor: ring, backgroundColor: colors.ink, left: px - HEAD / 2, top: top(y(mine)) - HEAD / 2 }]} />

        {resting && theirs !== null ? (
          <>
            <Tag name="You" value={mine} strong style={{ left: numbers, top: top(resting.you) }} />
            <Tag name="Ghost" value={theirs} style={{ left: numbers, top: top(resting.ghost) }} />
          </>
        ) : null}
        {picked && theirs !== null ? (
          <>
            <PlotText color={colors.ink} style={[styles.pair, { right: width - Math.max(px + 10, 100), top: top(high) - 34 }]}>
              {leading ? `You ${count(mine)}` : `Ghost ${count(theirs)}`}
            </PlotText>
            <PlotText color={colors.ink} style={[styles.pair, { left: Math.min(px - 10, width - 100), top: top(low) + 11 }]}>
              {leading ? `Ghost ${count(theirs)}` : `You ${count(mine)}`}
            </PlotText>
          </>
        ) : null}
      </View>
    </View>
  );
}

function PlotText({ color, style, children }: { color?: string; style?: object | object[]; children: string }) {
  const { colors } = useTheme();
  return (
    <Text allowFontScaling={false} numberOfLines={1} style={[styles.plotText, { color: color ?? colors.ink2 }, style]}>
      {children}
    </Text>
  );
}

function Tag({ name, value, strong = false, style }: { name: string; value: number; strong?: boolean; style: object }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tag, style]}>
      <Text allowFontScaling={false} style={{ color: colors.ink, fontSize: 12, lineHeight: 15 }}>
        {name}
      </Text>
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.tagValue, { color: colors.ink, fontWeight: strong ? '700' : '400' }]}>
        {count(value)}
      </Text>
    </View>
  );
}

/** A drawing in the ribbon's own coordinates, shifted to the plot. */
const VIEW = (width: number) => `0 ${PLOT.top} ${width} ${PLOT.height}`;

const Paper = memo(function Paper({ paths, width, accent }: { paths: TodayGraph['paths']; width: number; accent: string }) {
  const { colors } = useTheme();
  return (
    <Svg width={width} height={PLOT.height} viewBox={VIEW(width)} style={styles.drawing}>
      <Path d={paths.paper} stroke={colors.ink} strokeOpacity={0.11} />
      <Path d={paths.target} stroke={accent} strokeOpacity={0.75} strokeWidth={1.25} strokeDasharray="5 5" />
    </Svg>
  );
});

const Curves = memo(function Curves({ graph, width, ring, accent, later = false }: { graph: TodayGraph; width: number; ring: string; accent: string; later?: boolean }) {
  const { colors } = useTheme();
  const { paths, stickWidth } = graph;
  return (
    <Svg width={width} height={PLOT.height} viewBox={VIEW(width)} style={styles.drawing}>
      {later || paths.ghost ? null : <Path d={paths.area} fill={accent} fillOpacity={0.16} />}
      {paths.ahead ? <Path d={paths.ahead} stroke={colors.primary} strokeOpacity={0.5} strokeWidth={stickWidth} /> : null}
      {paths.behind ? <Path d={paths.behind} stroke={colors.miss} strokeOpacity={0.55} strokeWidth={stickWidth} /> : null}
      {paths.ghost ? (
        <Path d={paths.ghost} fill="none" stroke={colors.ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 6" />
      ) : null}
      <Path d={paths.line} fill="none" stroke={colors.ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {later ? null : <Path d={paths.dots} fill={colors.ink} stroke={ring} strokeWidth={1.5} />}
    </Svg>
  );
});

const SmallGraph = memo(function SmallGraph({ small, accent }: { small: TodayGraph['small']; accent: string }) {
  const { colors } = useTheme();
  const { x, y } = small.head;
  return (
    <Svg width={SMALL.width} height={SMALL.height} style={styles.smallGraph}>
      <Path d={small.area} fill={accent} fillOpacity={0.16} />
      {small.ghost ? <Path d={small.ghost} fill="none" stroke={colors.ink} strokeWidth={1.5} strokeLinecap="round" strokeDasharray="1 3.5" /> : null}
      <Path d={small.line} fill="none" stroke={colors.ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1={x} y1={y} x2={x + 0.01} y2={y} stroke={colors.ink} strokeWidth={9} strokeLinecap="round" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  // Above the goals, which pass beneath its foot.
  ribbon: {
    zIndex: 2,
    overflow: 'hidden',
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  stage: { position: 'absolute', left: 0, right: 0, height: RIBBON_HEIGHT },
  statusBar: { position: 'absolute', left: 0, right: 0, top: 0 },
  headline: { position: 'absolute', left: GUTTER, right: GUTTER, top: 78, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  figure: { fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  beside: { flexShrink: 1, fontSize: 18, lineHeight: 24, fontWeight: '500' },
  header: { position: 'absolute', left: 0, right: 0, top: RIBBON_STATUS_BAR, height: 48, flexDirection: 'row', alignItems: 'center', paddingLeft: GUTTER, paddingRight: SPACE.sm },
  date: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  day: { fontSize: 16, lineHeight: 24 },
  medium: { fontWeight: '500' },
  small14: { fontSize: 14, lineHeight: 20 },
  shrink: { flexShrink: 1 },
  headerButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 11, right: 10, width: 9, height: 9, borderRadius: RADIUS.pill },
  plot: { position: 'absolute', left: 0, right: 0, top: PLOT.top, height: PLOT.height },
  drawing: { position: 'absolute', left: 0, top: 0 },
  cut: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  plotText: { position: 'absolute', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  stop: { top: PLOT_BOTTOM - PLOT.top + 6, width: 60, textAlign: 'center' },
  target: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  targetNumber: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  pair: { fontSize: 16, lineHeight: 20, fontWeight: '700' },
  tag: { position: 'absolute' },
  tagValue: { fontSize: 18, lineHeight: 21, fontVariant: ['tabular-nums'] },
  head: { position: 'absolute', width: HEAD, height: HEAD, borderRadius: RADIUS.pill, borderWidth: 3 },
  ghostHead: { position: 'absolute', width: GHOST_HEAD, height: GHOST_HEAD, borderRadius: RADIUS.pill, borderWidth: 2 },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: SPACE.sm, paddingRight: GUTTER },
  ranges: { flexDirection: 'row' },
  range: { minWidth: 48, height: 48, paddingHorizontal: SPACE.md, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  mark: { width: 16, height: 3, borderRadius: RADIUS.mark },
  ghost: { height: 36, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingLeft: SPACE.md, paddingRight: 14, borderRadius: RADIUS.pill, borderWidth: HAIRLINE },
  smallHeadline: { position: 'absolute', left: GUTTER, right: SMALL.width + GUTTER + SPACE.sm, top: 440, height: 40, flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.sm },
  // Placed by hand: a shortened line has no baseline of its own.
  smallBeside: { flexShrink: 1, fontSize: 15, lineHeight: 24, fontWeight: '500', marginBottom: 1 },
  smallBesideLong: { fontSize: 13, lineHeight: 20 },
  smallGraph: { position: 'absolute', right: GUTTER, top: 431 },
  unfold: { position: 'absolute', left: 0, right: 0, bottom: 0, height: RIBBON_HEIGHT - RIBBON_TRAVEL },
});
