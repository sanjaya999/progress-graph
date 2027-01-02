/**
 * Native SVG charts. Y labels sit on the right so the latest value is next to
 * its label, and dragging across a plot selects a point.
 *
 * Each chart stacks three SVG layers: a memoized base (axes and data), an
 * optional ghost that fades in and out on the native driver, and a small
 * cursor layer. Scrubbing redraws only the cursor.
 */
import { niceScale } from '@progress-graph/core';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { leadSign, linePath, pickIndex } from '../lib/chartGeometry';
import { useTheme } from '../lib/theme';

const AXIS_WIDTH = 40;
const X_LABEL_HEIGHT = 20;
const PADDING_TOP = 8;
const DEFAULT_HEIGHT = 210;
/** Horizontal travel before a drag counts as a scrub rather than a scroll or tap. */
const SCRUB_SLOP = 6;
/** Critically damped (zeta = 1): no overshoot, steps on every native vsync. */
const GHOST_SPRING = { stiffness: 320, damping: 2 * Math.sqrt(320), mass: 1, overshootClamping: true };

const defaultTick = (value: number) => String(value);

type Scale = ReturnType<typeof niceScale>;

/** Primitive inputs that fix every coordinate, so memoized layers compare cheaply. */
interface Plot {
  width: number;
  height: number;
  count: number;
  min: number;
  max: number;
}

function geometry({ width, height, count, min, max }: Plot) {
  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const plotHeight = height - X_LABEL_HEIGHT - PADDING_TOP;
  const floor = PADDING_TOP + plotHeight;
  const span = max - min || 1;
  return {
    plotWidth,
    floor,
    x: (index: number) => ((index + 0.5) * plotWidth) / Math.max(1, count),
    y: (value: number) => floor - ((value - min) / span) * plotHeight,
  };
}

function labelIndexes(count: number): number[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  return [0, Math.round((count - 1) / 2), count - 1];
}

/**
 * Layer props are equal when every value is identical, with arrays compared
 * element by element: callers can map fresh arrays on each render and the SVG
 * still redraws only when a number, label or callback actually changes.
 */
function sameChartProps<P extends object>(previous: P, next: P): boolean {
  const keys = Object.keys(next) as Array<keyof P>;
  if (keys.length !== Object.keys(previous).length) return false;
  return keys.every((key) => {
    const a = previous[key];
    const b = next[key];
    if (Object.is(a, b)) return true;
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  });
}

/** Scrub and tap selection on `count` equal slots. See `usePlotTouch`. */
export function useChartTouch(
  count: number,
  plotWidth: number,
  selected: number | null,
  onSelect?: (index: number | null) => void,
) {
  return usePlotTouch(
    (x) => {
      const index = pickIndex(x, 0, plotWidth, count);
      return index < 0 ? null : index;
    },
    selected,
    onSelect,
  );
}

/**
 * Scrub and tap selection. Horizontal drags are claimed only once they clearly
 * beat vertical travel, so the page keeps scrolling; once claimed the scrub is
 * never handed back. `onSelect` fires only when the picked index changes.
 * `indexAt` names the entry at a place from the plot's left edge, or null.
 */
export function usePlotTouch(
  indexAt: (x: number) => number | null,
  selected: number | null,
  onSelect?: (index: number | null) => void,
) {
  const latest = useRef({ indexAt, onSelect });
  latest.current = { indexAt, onSelect };
  // Follows the parent, which may clear the selection itself (say, on a new range).
  const picked = useRef<number | null>(selected);
  picked.current = selected;
  return useMemo(() => {
    const select = (index: number | null) => {
      if (picked.current === index) return;
      picked.current = index;
      latest.current.onSelect?.(index);
    };
    const pick = (x: number) => {
      const index = latest.current.indexAt(x);
      if (index !== null) select(index);
    };
    let originX = 0;
    let scrubbing = false;
    let touch: { pageX: number; pageY: number } | null = null;

    const pan = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > SCRUB_SLOP && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderGrant: (event, g) => {
        scrubbing = true;
        // The pan owns this gesture, so its release must never read as a tap.
        touch = null;
        originX = event.nativeEvent.locationX - g.dx;
        pick(event.nativeEvent.locationX);
      },
      onPanResponderMove: (_, g) => pick(originX + g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: () => {
        scrubbing = false;
        select(null);
      },
      onPanResponderTerminate: () => {
        scrubbing = false;
        select(null);
      },
    });

    // A tap never becomes a pan responder, so read it from raw touches. A tap on
    // the inspected point clears it.
    const onTouchStart = (event: GestureResponderEvent) => {
      const { pageX, pageY } = event.nativeEvent;
      touch = { pageX, pageY };
    };
    const onTouchEnd = (event: GestureResponderEvent) => {
      const start = touch;
      touch = null;
      if (!start || scrubbing || !latest.current.onSelect) return;
      const { pageX, pageY, locationX } = event.nativeEvent;
      if (Math.abs(pageX - start.pageX) > SCRUB_SLOP || Math.abs(pageY - start.pageY) > SCRUB_SLOP) return;
      const index = latest.current.indexAt(locationX);
      if (index !== null) select(index === picked.current ? null : index);
    };
    return { ...pan.panHandlers, onTouchStart, onTouchEnd };
  }, []);
}

function Frame({
  height,
  count,
  selected,
  onSelect,
  accessibilityLabel,
  children,
}: {
  height: number;
  count: number;
  selected: number | null;
  onSelect?: (index: number | null) => void;
  accessibilityLabel: string;
  /** Rendered once the width is known. */
  children: (width: number) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const touch = useChartTouch(count, Math.max(0, width - AXIS_WIDTH), selected, onSelect);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      // Whole pixels: sub-pixel layout passes would otherwise redraw every layer.
      onLayout={(event) => setWidth(Math.round(event.nativeEvent.layout.width))}
      style={{ height }}
      {...touch}
    >
      {/* Touches go to the wrapper so locationX is relative to the plot. */}
      {width > 0 ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>{children(width)}</View> : null}
    </View>
  );
}

/** One absolutely positioned SVG layer. */
function Layer({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      {children}
    </Svg>
  );
}

function Axes({ plot, ticks, labels, formatTick }: { plot: Plot; ticks: number[]; labels: string[]; formatTick: (value: number) => string }) {
  const { colors } = useTheme();
  const { plotWidth, x, y } = geometry(plot);
  const { width, height, count } = plot;
  return (
    <>
      {ticks.map((tick) => (
        <Line key={`grid-${tick}`} x1={0} x2={plotWidth} y1={y(tick)} y2={y(tick)} stroke={colors.hairline} />
      ))}
      {ticks.map((tick) => (
        <SvgText key={`tick-${tick}`} x={width} y={y(tick) + 4} fontSize={11} fill={colors.ink2} textAnchor="end">
          {formatTick(tick)}
        </SvgText>
      ))}
      {labelIndexes(count).map((index) => {
        const first = index === 0 && count > 1;
        const last = index === count - 1 && count > 1;
        return (
          <SvgText
            key={`label-${index}`}
            x={first ? 0 : last ? plotWidth : x(index)}
            y={height - 4}
            fontSize={11}
            fill={colors.ink2}
            textAnchor={first ? 'start' : last ? 'end' : 'middle'}
          >
            {labels[index]}
          </SvgText>
        );
      })}
    </>
  );
}

/** Fades the ghost on the native driver; the SVG inside never redraws for it. */
function GhostFade({ visible, children }: { visible: boolean; children: ReactNode }) {
  const opacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.spring(opacity, { ...GHOST_SPRING, toValue: visible ? 1 : 0, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [opacity, visible]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>{children}</Animated.View>;
}

/** Vertical segment from the ghost to the current value: green ahead, red behind, nothing when level. */
function RacingGap({ x, current, ghost, y }: { x: number; current: number | null; ghost: number | null; y: (value: number) => number }) {
  const { colors } = useTheme();
  const sign = leadSign(current, ghost);
  if (sign === 0 || current === null || ghost === null) return null;
  return (
    <Line x1={x} x2={x} y1={y(ghost)} y2={y(current)} stroke={sign > 0 ? colors.done : colors.miss} strokeWidth={2} strokeLinecap="round" />
  );
}

export interface ChartProps {
  labels: string[];
  height?: number;
  selected?: number | null;
  onSelect?: (index: number | null) => void;
  accessibilityLabel: string;
  formatTick?: (value: number) => string;
}

interface GhostProps {
  /** Previous window aligned by offset; null where it has no value. Always part of the Y scale. */
  ghost?: Array<number | null>;
  /** Whether the ghost is drawn. Toggling it never moves the axis. */
  showGhost?: boolean;
  /** Point the cursor rests on while nothing is selected. Defaults to the last. */
  restIndex?: number;
}

interface LineChartProps extends ChartProps, GhostProps {
  /** The 2px ink line. */
  values: number[];
  /** Raw readings drawn as muted dots behind the line. */
  dots?: number[];
  /** A second series on the same scale, drawn dashed and muted. */
  compare?: number[];
  /** Dashed reference such as the 100 start of period. */
  baseline?: number;
  /** A marker shape per point on the ink line (see `MarkGlyph`); null draws none. */
  marks?: Array<number | null>;
}

interface BarChartProps extends ChartProps, GhostProps {
  /** Null leaves a stub: the period has nothing to score. */
  values: Array<number | null>;
  barColor: (value: number, index: number) => string;
  /** Dashed target line. */
  target?: number;
  max?: number;
}

const finite = (values: ReadonlyArray<number | null | undefined>) =>
  values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));

/**
 * Three marker shapes that read in both themes without color: a filled dot, a
 * ring, and a square. Further kinds repeat them.
 */
export function MarkGlyph({ kind, x, y }: { kind: number; x: number; y: number }) {
  const { colors } = useTheme();
  switch (kind % 3) {
    case 0:
      return <Circle cx={x} cy={y} r={3.5} fill={colors.ink} stroke={colors.canvas} strokeWidth={1.5} />;
    case 1:
      return <Circle cx={x} cy={y} r={3.5} fill={colors.canvas} stroke={colors.ink} strokeWidth={1.5} />;
    default:
      return <Rect x={x - 3.5} y={y - 3.5} width={7} height={7} fill={colors.ink2} stroke={colors.canvas} strokeWidth={1} />;
  }
}

/** One marker sized for a legend row. */
export function MarkSwatch({ kind }: { kind: number }) {
  return (
    <Svg width={10} height={10}>
      <MarkGlyph kind={kind} x={5} y={5} />
    </Svg>
  );
}

const LineBase = memo(function LineBase({
  width, height, count, min, max, ticks, labels, formatTick, values, dots, compare, baseline, marks,
}: Plot & {
  ticks: number[];
  labels: string[];
  formatTick: (value: number) => string;
  values: number[];
  dots?: number[];
  compare?: number[];
  baseline?: number;
  marks?: Array<number | null>;
}) {
  const { colors } = useTheme();
  const plot = { width, height, count, min, max };
  const { plotWidth, floor, x, y } = geometry(plot);
  const line = linePath(values, x, y);
  return (
    <Layer width={width} height={height}>
      <Axes plot={plot} ticks={ticks} labels={labels} formatTick={formatTick} />
      {values.length ? (
        <Path d={`${line} L${x(values.length - 1)} ${floor} L${x(0)} ${floor} Z`} fill={colors.ink} fillOpacity={0.05} />
      ) : null}
      {baseline === undefined ? null : (
        <Line x1={0} x2={plotWidth} y1={y(baseline)} y2={y(baseline)} stroke={colors.ink3} strokeDasharray="3 4" />
      )}
      {dots?.map((value, i) => <Circle key={i} cx={x(i)} cy={y(value)} r={2.5} fill={colors.ink3} />)}
      {compare?.length ? (
        <Path d={linePath(compare, x, y)} stroke={colors.ink2} strokeWidth={1.5} strokeDasharray="5 4" fill="none" strokeLinejoin="round" />
      ) : null}
      <Path d={line} stroke={colors.ink} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {marks?.map((kind, i) =>
        kind === null || values[i] === undefined ? null : <MarkGlyph key={i} kind={kind} x={x(i)} y={y(values[i])} />,
      )}
    </Layer>
  );
}, sameChartProps);

const LineGhost = memo(function LineGhost({ ghost, ...plot }: Plot & { ghost: Array<number | null> }) {
  const { colors } = useTheme();
  const { x, y } = geometry(plot);
  return (
    <Layer width={plot.width} height={plot.height}>
      <Path
        d={linePath(ghost, x, y)}
        stroke={colors.ink3}
        strokeWidth={1.5}
        strokeDasharray="4 3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Layer>
  );
}, sameChartProps);

export const LineChart = memo(function LineChart({
  values, dots, compare, baseline, marks, ghost, showGhost = false, restIndex, selected, labels,
  height = DEFAULT_HEIGHT, onSelect, accessibilityLabel, formatTick = defaultTick,
}: LineChartProps) {
  const { colors } = useTheme();
  const scale: Scale = useMemo(
    () => niceScale(finite([...values, ...(dots ?? []), ...(compare ?? []), ...(ghost ?? []), baseline])),
    [values, dots, compare, ghost, baseline],
  );
  const count = values.length;
  return (
    <Frame height={height} count={count} selected={selected ?? null} onSelect={onSelect} accessibilityLabel={accessibilityLabel}>
      {(width) => {
        const plot = { width, height, count, min: scale.min, max: scale.max };
        const { floor, x, y } = geometry(plot);
        // A selection from a longer series can outlive it for a render; ignore it until cleared.
        const scrubbed = selected != null && selected >= 0 && selected < count;
        const index = scrubbed ? selected : (restIndex ?? count - 1);
        const ghostValue = showGhost ? ghost?.[index] ?? null : null;
        const current = values[index];
        return (
          <>
            <LineBase
              {...plot}
              ticks={scale.ticks}
              labels={labels}
              formatTick={formatTick}
              values={values}
              dots={dots}
              compare={compare}
              baseline={baseline}
              marks={marks}
            />
            {ghost ? (
              <GhostFade visible={showGhost}>
                <LineGhost {...plot} ghost={ghost} />
              </GhostFade>
            ) : null}
            {count > 0 ? (
              <Layer width={width} height={height}>
                {scrubbed ? <Line x1={x(index)} x2={x(index)} y1={PADDING_TOP} y2={floor} stroke={colors.strong} /> : null}
                {compare?.[index] === undefined ? null : <Circle cx={x(index)} cy={y(compare[index])} r={3} fill={colors.ink2} />}
                <RacingGap x={x(index)} current={current ?? null} ghost={ghostValue} y={y} />
                {ghostValue === null ? null : (
                  <Circle cx={x(index)} cy={y(ghostValue)} r={3} fill={colors.canvas} stroke={colors.ink3} strokeWidth={1.5} />
                )}
                {current === undefined ? null : (
                  <Circle cx={x(index)} cy={y(current)} r={4.5} fill={colors.ink} stroke={colors.canvas} strokeWidth={2} />
                )}
              </Layer>
            ) : null}
          </>
        );
      }}
    </Frame>
  );
}, sameChartProps);

function barSize(plotWidth: number, count: number) {
  const slot = plotWidth / Math.max(1, count);
  return { slot, barWidth: Math.max(1, Math.min(18, slot - 2)) };
}

const BarBase = memo(function BarBase({
  width, height, count, min, max, ticks, labels, formatTick, values, barColor, target,
}: Plot & {
  ticks: number[];
  labels: string[];
  formatTick: (value: number) => string;
  values: Array<number | null>;
  barColor: (value: number, index: number) => string;
  target?: number;
}) {
  const { colors } = useTheme();
  const plot = { width, height, count, min, max };
  const { plotWidth, x, y } = geometry(plot);
  const { barWidth } = barSize(plotWidth, count);
  return (
    <Layer width={width} height={height}>
      <Axes plot={plot} ticks={ticks} labels={labels} formatTick={formatTick} />
      {values.map((value, i) => {
        const top = value === null ? y(0) - 2 : Math.min(y(value), y(0) - 2);
        return (
          <Rect
            key={i}
            x={x(i) - barWidth / 2}
            y={top}
            width={barWidth}
            height={y(0) - top}
            rx={Math.min(4, barWidth / 2)}
            fill={value === null ? colors.strong : barColor(value, i)}
          />
        );
      })}
      {target === undefined ? null : (
        <Line x1={0} x2={plotWidth} y1={y(target)} y2={y(target)} stroke={colors.ink} strokeDasharray="4 4" />
      )}
    </Layer>
  );
}, sameChartProps);

/** A 2px tick per period at the ghost's score, slightly wider than the bar. */
const BarGhost = memo(function BarGhost({ ghost, ...plot }: Plot & { ghost: Array<number | null> }) {
  const { colors } = useTheme();
  const { plotWidth, x, y } = geometry(plot);
  const { slot, barWidth } = barSize(plotWidth, plot.count);
  // Never wider than its slot, so ticks on dense ranges stay apart and inside the plot.
  const half = Math.min(slot / 2, barWidth / 2 + 2);
  return (
    <Layer width={plot.width} height={plot.height}>
      {ghost.map((value, i) =>
        value === null || i >= plot.count ? null : (
          <Line
            key={i}
            x1={Math.max(0, x(i) - half)}
            x2={Math.min(plotWidth, x(i) + half)}
            y1={y(value)}
            y2={y(value)}
            stroke={colors.ink3}
            strokeWidth={2}
          />
        ),
      )}
    </Layer>
  );
}, sameChartProps);

export const BarChart = memo(function BarChart({
  values, barColor, target, max, ghost, showGhost = false, restIndex, selected, labels,
  height = DEFAULT_HEIGHT, onSelect, accessibilityLabel, formatTick = defaultTick,
}: BarChartProps) {
  const { colors } = useTheme();
  const scale: Scale = useMemo(
    () => niceScale(finite([...values, ...(ghost ?? []), target, max]), { floor: 0 }),
    [values, ghost, target, max],
  );
  const count = values.length;
  return (
    <Frame height={height} count={count} selected={selected ?? null} onSelect={onSelect} accessibilityLabel={accessibilityLabel}>
      {(width) => {
        const plot = { width, height, count, min: scale.min, max: scale.max };
        const { plotWidth, x, y } = geometry(plot);
        const { slot, barWidth } = barSize(plotWidth, count);
        // A selection from a longer series can outlive it for a render; ignore it until cleared.
        const scrubbed = selected != null && selected >= 0 && selected < count;
        const index = scrubbed ? selected : (restIndex ?? count - 1);
        const ghostValue = showGhost ? ghost?.[index] ?? null : null;
        // Beside the bar, so the gap never hides inside a bar of the same color;
        // on the left for the last bar, so it never leaves the plot.
        const gapRight = x(index) + barWidth / 2 + 4;
        const gapX = gapRight > plotWidth - 1 ? x(index) - barWidth / 2 - 4 : gapRight;
        return (
          <>
            {scrubbed ? (
              <Layer width={width} height={height}>
                <Rect x={x(index) - slot / 2} y={PADDING_TOP} width={slot} height={y(0) - PADDING_TOP} fill={colors.sunken} />
              </Layer>
            ) : null}
            <BarBase
              {...plot}
              ticks={scale.ticks}
              labels={labels}
              formatTick={formatTick}
              values={values}
              barColor={barColor}
              target={target}
            />
            {ghost ? (
              <GhostFade visible={showGhost}>
                <BarGhost {...plot} ghost={ghost} />
              </GhostFade>
            ) : null}
            {ghostValue === null ? null : (
              <Layer width={width} height={height}>
                <RacingGap x={gapX} current={values[index] ?? null} ghost={ghostValue} y={y} />
              </Layer>
            )}
          </>
        );
      }}
    </Frame>
  );
}, sameChartProps);
