/**
 * One line per person from a shared start, each ending in its owner's face. Mine is solid and
 * strongest; the others differ by dash as well as by face, so no one needs color to tell them apart.
 */
import { DUEL_BASELINE } from '@progress-graph/core';
import type { SocialPerson } from '@progress-graph/core';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { RADIUS } from '../../../lib/tokens';
import { Face } from '../Face';
import { nearestDay, plotLines } from './plot';

export interface ChartPlayer {
  userId: string;
  person: SocialPerson;
  points: number[];
  isMe: boolean;
  dash: string | undefined;
}

const HEIGHT = 264;
const LABELS = 22;
const FACE = 32;
const INSET = { top: 26, bottom: 26, left: 14, right: 26 } as const;
const DRAW = { stiffness: 38, damping: 2 * Math.sqrt(38), mass: 1, useNativeDriver: true, restDisplacementThreshold: 0.002, restSpeedThreshold: 0.002 } as const;
const POP = { stiffness: 300, damping: 2 * Math.sqrt(300), mass: 1, useNativeDriver: true } as const;
const POP_AFTER_MS = 420;

export function DuelChart({
  players,
  labels,
  width,
  focus,
  description,
  onScrub,
}: {
  /** The best first. */
  players: ChartPlayer[];
  /** One per day slot, empty where none is drawn. */
  labels: string[];
  width: number;
  /** The one to bring forward, or null. */
  focus: string | null;
  description: string;
  onScrub: (day: number | null) => void;
}) {
  const { colors, surfaces } = useTheme();
  const slots = labels.length;
  const plot = useMemo(() => plotLines(players, DUEL_BASELINE, slots, { width, height: HEIGHT, inset: INSET }, FACE + 2), [players, slots, width]);
  const [day, setDay] = useState<number | null>(null);
  const counted = Math.max(0, ...players.map((player) => player.points.length));

  const latest = useRef({ days: plot.days, counted, onScrub });
  latest.current = { days: plot.days, counted, onScrub };
  const [responder] = useState(() => {
    let left = 0;
    let shown: number | null = null;
    const show = (next: number | null) => {
      if (next === shown) return;
      shown = next;
      if (next !== null) haptics.select();
      setDay(next);
      latest.current.onScrub(next);
    };
    return PanResponder.create({
      // Up and down stay with the page.
      onMoveShouldSetPanResponder: (_, { dx, dy }) => latest.current.counted > 1 && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }, { dx }) => {
        left = nativeEvent.locationX - dx;
      },
      onPanResponderMove: (_, { dx }) => show(nearestDay(latest.current.days, left + dx, latest.current.counted)),
      onPanResponderRelease: () => show(null),
      onPanResponderTerminate: () => show(null),
    });
  });

  // Mine last, so it lies over the others.
  const drawn = players.map((player, index) => ({ player, line: plot.lines[index] })).sort((a, b) => Number(a.player.isMe) - Number(b.player.isMe));
  const mine = drawn.find(({ player }) => player.isMe)?.line;
  const area = mine && mine.points.length > 1 ? `${mine.path}L${mine.points[mine.points.length - 1].x} ${HEIGHT}L${mine.points[0].x} ${HEIGHT}Z` : null;
  const dim = (userId: string) => (focus && focus !== userId ? 0.22 : 1);

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={description} style={{ width, height: HEIGHT + LABELS }}>
      <Svg width={width} height={HEIGHT} style={StyleSheet.absoluteFill}>
        <Line x1={INSET.left} x2={width - INSET.right} y1={plot.baseline} y2={plot.baseline} stroke={colors.strong} strokeWidth={1} strokeDasharray="2 5" strokeLinecap="round" />
      </Svg>
      <Reveal width={width}>
        <Svg width={width} height={HEIGHT}>
          <Defs>
            <LinearGradient id="mine" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.primary} stopOpacity={0.2} />
              <Stop offset="1" stopColor={colors.primary} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {area ? <Path d={area} fill="url(#mine)" opacity={dim(mine?.userId ?? '')} /> : null}
          {drawn.map(({ player, line }) => (
            <Path
              key={player.userId}
              d={line.path}
              stroke={player.isMe || focus === player.userId ? colors.primary : colors.ink2}
              strokeWidth={player.isMe ? 3.5 : 2.25}
              strokeDasharray={player.dash}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity={dim(player.userId)}
              fill="none"
            />
          ))}
        </Svg>
      </Reveal>
      {day !== null && plot.days[day] !== undefined ? (
        <Svg width={width} height={HEIGHT} style={StyleSheet.absoluteFill}>
          <Line x1={plot.days[day]} x2={plot.days[day]} y1={0} y2={HEIGHT} stroke={colors.strong} strokeWidth={1} />
          {drawn.map(({ player, line }) => {
            const point = line.points[day + 1];
            return point ? (
              <Circle key={player.userId} cx={point.x} cy={point.y} r={player.isMe ? 6 : 5} fill={player.isMe ? colors.primary : colors.ink2} stroke={colors.canvas} strokeWidth={2} />
            ) : null;
          })}
        </Svg>
      ) : null}
      {drawn.map(({ player, line }) => (
        <Pop key={player.userId} left={line.face.x - FACE / 2} top={line.face.y - FACE / 2}>
          <View
            style={{
              borderRadius: RADIUS.pill,
              borderWidth: 2,
              // The ring keeps a face apart from the line it ends.
              borderColor: player.isMe ? surfaces.primary : surfaces.canvas,
              backgroundColor: surfaces.canvas,
              opacity: day === null ? dim(player.userId) : 0.35,
            }}
          >
            <Face person={player.person} size={FACE - 4} />
          </View>
        </Pop>
      ))}
      <View pointerEvents="none" style={styles.labels}>
        {labels.map((label, index) =>
          label ? (
            <T
              key={index}
              variant="caption"
              maxFontSizeMultiplier={1.2}
              color={index === day ? colors.ink : undefined}
              style={[styles.label, { left: Math.min(width - 60, Math.max(0, (plot.days[index] ?? 0) - 30)) }]}
            >
              {label}
            </T>
          ) : null,
        )}
      </View>
      {/* On top, so positions are measured from the chart and not from a face. */}
      <View style={StyleSheet.absoluteFill} {...responder.panHandlers} />
    </View>
  );
}

/** Uncovers the lines from left to right once, moving two views against each other. */
function Reveal({ width, children }: { width: number; children: ReactNode }) {
  const [shown] = useState(() => new Animated.Value(0));
  const [moves] = useState(() => ({
    outer: shown.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }),
    inner: shown.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }),
  }));
  useEffect(() => {
    const animation = Animated.spring(shown, { ...DRAW, toValue: 1 });
    animation.start();
    return () => animation.stop();
  }, [shown]);
  return <Window outer={moves.outer} inner={moves.inner} width={width} content={children} />;
}

type Move = Animated.AnimatedInterpolation<number>;

const Window = memo(function Window({ outer, inner, width, content }: { outer: Move; inner: Move; width: number; content: ReactNode }) {
  return (
    <Animated.View style={{ width, height: HEIGHT, overflow: 'hidden', transform: [{ translateX: outer }] }}>
      <Animated.View style={{ width, height: HEIGHT, transform: [{ translateX: inner }] }}>{content}</Animated.View>
    </Animated.View>
  );
});

/** A face arriving where its line ends. */
function Pop({ left, top, children }: { left: number; top: number; children: ReactNode }) {
  const [scale] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.sequence([Animated.delay(POP_AFTER_MS), Animated.spring(scale, { ...POP, toValue: 1 })]);
    animation.start();
    return () => animation.stop();
  }, [scale]);
  return <Animated.View style={{ position: 'absolute', left, top, transform: [{ scale }] }}>{children}</Animated.View>;
}

/** The start of a line, as the key beside a name. */
export const LineKey = memo(function LineKey({ isMe, dash }: { isMe: boolean; dash: string | undefined }) {
  const { colors } = useTheme();
  return (
    <Svg width={26} height={6}>
      <Path d="M2 3H24" stroke={isMe ? colors.primary : colors.ink2} strokeWidth={isMe ? 3.5 : 2.25} strokeDasharray={dash} strokeLinecap="round" />
    </Svg>
  );
});

export const CHART_HEIGHT = HEIGHT + LABELS;

const styles = StyleSheet.create({
  labels: { position: 'absolute', left: 0, right: 0, top: HEIGHT, height: LABELS },
  label: { position: 'absolute', width: 60, textAlign: 'center', top: 2 },
});
