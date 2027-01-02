/**
 * Today's graph as a part for any page: paper with numbers and dates, a line with its dots, a dashed
 * target with its sentence, a second dotted line, a ghost with a stick per entry, and a forecast that
 * ends in a ring. A finger on it picks an entry. `graph` comes from `buildLineGraph`.
 */
import { memo } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { clearOfTags, restingTags } from '../../lib/graph';
import type { LineGraph as Graph } from '../../lib/graph';
import type { HexColor } from '../../lib/palette';
import { useTheme } from '../../lib/theme';
import { quietOn } from '../../lib/tint';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { usePlotTouch } from '../charts';

/** Room above and below the plot for the dots on its edges, the sentence and the dates. */
const ABOVE = 26;
const BELOW = 26;
const HEAD = 19;
const GHOST_HEAD = 12;
const END = 15;
/** How strongly what comes after the chosen entry still shows. */
const LATER = 0.28;

interface Mark {
  /** The words on the line. */
  label: string;
  /** Its value, beside the plot. */
  number: string;
}

export function LineGraph({
  graph,
  values,
  ghost = null,
  selected,
  onSelect,
  spoken,
  tone,
  accent = tone,
  stage,
  level,
  date,
  target,
  second,
  endDate,
  tags,
  note = 15,
  dates,
}: {
  graph: Graph;
  /** What the graph was built from. */
  values: readonly number[];
  ghost?: ReadonlyArray<number | null> | null;
  /** The entry under the finger; null for the newest. */
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** The whole graph in one sentence, for a screen reader. */
  spoken: string;
  /** The card's strong color, for the sticks and loose dots; `accent` is the one of the words and the target, when it differs. */
  tone: string;
  accent?: string;
  /** The color the graph lies on, which rings its dots. */
  stage: string;
  /** A level's number, such as "75" or "1,800". */
  level: (value: number) => string;
  /** An entry's date, such as "Dec 1" or "Today"; null for none. */
  date: (index: number) => string | null;
  target?: Mark;
  second?: Mark;
  /** The date at the end of the forecast. */
  endDate?: string;
  /** Names "You" and "Ghost" at the curves' ends and beside the finger. */
  tags?: (value: number) => string;
  /** The size of the words on the lines. */
  note?: 14 | 15;
  /** Fades the dates, for a graph that folds away. */
  dates?: Animated.AnimatedInterpolation<number>;
}) {
  const { colors } = useTheme();
  const { box, count, x, y } = graph;
  const { width, right, numbers, bottom } = box;
  const offset = box.top - ABOVE;
  const height = bottom - box.top + ABOVE + BELOW;

  const at = selected === null ? count - 1 : Math.min(selected, count - 1);
  const picked = at < count - 1;
  const touch = usePlotTouch(graph.nearest, picked ? at : null, onSelect);

  const mine = values[at];
  const theirs = ghost?.[at] ?? null;
  const px = x(at);
  const resting = tags && !picked && theirs !== null ? restingTags(graph, mine, theirs) : null;
  const clear = (place: number) => clearOfTags(place, resting);
  const high = Math.min(y(mine), theirs === null ? Infinity : y(theirs));
  const low = Math.max(y(mine), theirs === null ? -Infinity : y(theirs));
  const leading = theirs === null || mine >= theirs;
  const pair = tags && picked && theirs !== null;
  const top = (value: number) => value - offset;
  /** The lower label of a chosen entry reaches down to the dates when the curves are low. */
  const underPair = (place: number) => pair && low > bottom - 24 && place > px - 45 && place < px + 100;
  const view = `0 ${offset} ${width} ${height}`;
  const layer = { graph, width, height, view, ring: stage, tone, accent };
  const words = { fontSize: note, lineHeight: 20 };
  const quiet = quietOn(stage as HexColor, colors);

  const mark = (value: number, { label, number }: Mark, ink: string, side: 'left' | 'right') => (
    <>
      <PlotText color={ink} style={[styles.sentence, words, { top: top(y(value)) - 22 }, side === 'left' ? { left: GUTTER } : { right: width - right + SPACE.sm }]}>
        {label}
      </PlotText>
      {clear(y(value)) ? (
        <PlotText color={ink} style={[styles.number, { fontSize: note, left: numbers, top: top(y(value)) - 9 }]}>
          {number}
        </PlotText>
      ) : null}
    </>
  );

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.plot, { top: offset, height }]} {...touch}>
      {/* Touches go to this box, so a finger's place is measured from the card's edge. */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Paper {...layer} />
        <View style={[StyleSheet.absoluteFill, { opacity: picked ? LATER : 0 }]}>
          <Curves {...layer} later />
        </View>
        {/* The entries up to the chosen one: the same drawing at full strength, cut off there. */}
        <View style={[styles.cut, { width: picked ? px : width }]}>
          <Curves {...layer} />
        </View>
        {graph.end ? (
          <View style={{ opacity: picked ? LATER : 1 }}>
            <Ahead {...layer} />
            <View style={[styles.end, { borderColor: accent, backgroundColor: stage, left: graph.end.x - END / 2, top: top(graph.end.y) - END / 2 }]} />
          </View>
        ) : null}

        {graph.levels.filter((line) => line.labelled && clear(line.y)).map((line) => (
          <PlotText key={line.value} color={quiet} style={{ left: numbers, top: top(line.y) - 8 }}>
            {level(line.value)}
          </PlotText>
        ))}
        <Animated.View style={[StyleSheet.absoluteFill, dates ? { opacity: dates } : null]}>
          {graph.stops.filter((stop) => stop.labelled && !underPair(stop.x)).map((stop) => {
            const text = date(stop.index);
            return text ? <Stop key={stop.index} x={stop.x} top={top(bottom) + 6} text={text} color={quiet} /> : null;
          })}
          {graph.end?.labelled && endDate ? <Stop x={graph.end.x} top={top(bottom) + 6} text={endDate} color={quiet} /> : null}
        </Animated.View>
        {second && graph.second !== null ? mark(graph.second, second, colors.ink, 'left') : null}
        {target && graph.target !== null ? mark(graph.target, target, accent, graph.targetSide) : null}

        {tags && theirs !== null ? (
          <View style={[styles.ghostHead, { borderColor: colors.ink, backgroundColor: stage, left: px - GHOST_HEAD / 2, top: top(y(theirs)) - GHOST_HEAD / 2 }]} />
        ) : null}
        <View style={[styles.head, { borderColor: stage, backgroundColor: colors.ink, left: px - HEAD / 2, top: top(y(mine)) - HEAD / 2 }]} />

        {resting && tags && theirs !== null ? (
          <>
            <Tag name="You" value={tags(mine)} strong style={{ left: numbers, top: top(resting.you) }} />
            <Tag name="Ghost" value={tags(theirs)} style={{ left: numbers, top: top(resting.ghost) }} />
          </>
        ) : null}
        {pair ? (
          <>
            <PlotText color={colors.ink} style={[styles.pair, { right: width - Math.max(px + 10, 100), top: top(high) - 34 }]}>
              {leading ? `You ${tags(mine)}` : `Ghost ${tags(theirs)}`}
            </PlotText>
            <PlotText color={colors.ink} style={[styles.pair, { left: Math.min(px - 10, width - 100), top: top(low) + 11 }]}>
              {leading ? `Ghost ${tags(theirs)}` : `You ${tags(mine)}`}
            </PlotText>
          </>
        ) : null}
      </View>
    </View>
  );
}

/** A small text anywhere on a plot. It never grows with the phone's text, or it would cover the curve. */
export function PlotText({ color, style, children }: { color?: string; style?: object | object[]; children: string }) {
  const { colors } = useTheme();
  return (
    <Text allowFontScaling={false} numberOfLines={1} style={[styles.plotText, { color: color ?? colors.ink2 }, style]}>
      {children}
    </Text>
  );
}

/** A date, centered under its line. */
export function Stop({ x, top, text, width = 60, color, strong = false }: { x: number; top: number; text: string; width?: number; color?: string; strong?: boolean }) {
  return <PlotText color={color} style={[styles.stop, { left: x - width / 2, top, width }, strong ? styles.strong : {}]}>{text}</PlotText>;
}

function Tag({ name, value, strong = false, style }: { name: string; value: string; strong?: boolean; style: object }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tag, style]}>
      <Text allowFontScaling={false} style={{ color: colors.ink, fontSize: 12, lineHeight: 15 }}>
        {name}
      </Text>
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.tagValue, { color: colors.ink, fontWeight: strong ? '700' : '400' }]}>
        {value}
      </Text>
    </View>
  );
}

interface Layer {
  graph: Graph;
  width: number;
  height: number;
  /** The drawing keeps the card's own coordinates, shifted to the plot. */
  view: string;
  ring: string;
  tone: string;
  accent: string;
}

const Paper = memo(function Paper({ graph: { paths }, width, height, view, accent }: Layer) {
  const { colors } = useTheme();
  return (
    <Svg width={width} height={height} viewBox={view} style={styles.drawing}>
      <Path d={paths.paper} stroke={colors.ink} strokeOpacity={0.11} />
      {paths.second ? <Path d={paths.second} stroke={colors.ink} strokeOpacity={0.6} strokeWidth={1.25} strokeLinecap="round" strokeDasharray="1 5" /> : null}
      {paths.target ? <Path d={paths.target} stroke={accent} strokeOpacity={0.75} strokeWidth={1.25} strokeDasharray="5 5" /> : null}
    </Svg>
  );
});

const Curves = memo(function Curves({ graph: { paths, stickWidth }, width, height, view, ring, tone, accent, later = false }: Layer & { later?: boolean }) {
  const { colors } = useTheme();
  return (
    <Svg width={width} height={height} viewBox={view} style={styles.drawing}>
      {later || paths.ghost || !paths.area ? null : <Path d={paths.area} fill={accent} fillOpacity={0.16} />}
      {paths.singles ? <Path d={paths.singles} fill={tone} fillOpacity={0.6} /> : null}
      {paths.ahead ? <Path d={paths.ahead} stroke={tone} strokeOpacity={0.5} strokeWidth={stickWidth} /> : null}
      {paths.behind ? <Path d={paths.behind} stroke={colors.miss} strokeOpacity={0.55} strokeWidth={stickWidth} /> : null}
      {paths.ghost ? (
        <Path d={paths.ghost} fill="none" stroke={colors.ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 6" />
      ) : null}
      <Path d={paths.line} fill="none" stroke={colors.ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {later || !paths.dots ? null : <Path d={paths.dots} fill={colors.ink} stroke={ring} strokeWidth={1.5} />}
    </Svg>
  );
});

const Ahead = memo(function Ahead({ graph: { paths }, width, height, view, accent }: Layer) {
  return (
    <Svg width={width} height={height} viewBox={view} style={styles.drawing}>
      <Path d={paths.forecast} fill="none" stroke={accent} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="3 7" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  plot: { position: 'absolute', left: 0, right: 0 },
  drawing: { position: 'absolute', left: 0, top: 0 },
  cut: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  plotText: { position: 'absolute', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  stop: { textAlign: 'center' },
  strong: { fontWeight: '700' },
  sentence: { fontWeight: '500' },
  number: { lineHeight: 18, fontWeight: '700' },
  pair: { fontSize: 16, lineHeight: 20, fontWeight: '700' },
  tag: { position: 'absolute' },
  tagValue: { fontSize: 18, lineHeight: 21, fontVariant: ['tabular-nums'] },
  head: { position: 'absolute', width: HEAD, height: HEAD, borderRadius: RADIUS.pill, borderWidth: 3 },
  ghostHead: { position: 'absolute', width: GHOST_HEAD, height: GHOST_HEAD, borderRadius: RADIUS.pill, borderWidth: 2 },
  end: { position: 'absolute', width: END, height: END, borderRadius: RADIUS.pill, borderWidth: 2.5 },
});
