/**
 * Native SVG charts. Y labels sit on the right so the latest value is next to
 * its label, and dragging across a plot selects a point.
 */
import { memo, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PanResponder, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { useTheme } from '../lib/theme';

const AXIS_WIDTH = 40;
const X_LABEL_HEIGHT = 20;
const PADDING_TOP = 8;

function niceStep(span: number): number {
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= raw) ?? 10;
  return factor * magnitude;
}

function scaleFor(values: number[], include: number[], fromZero: boolean) {
  const all = [...values, ...include];
  let min = fromZero ? 0 : Math.min(...all);
  let max = Math.max(...all);
  if (!Number.isFinite(min) || !Number.isFinite(max)) [min, max] = [0, 1];
  if (max - min < 1e-6) {
    max += 1;
    if (!fromZero) min -= 1;
  }
  const step = niceStep(max - min);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let tick = low; tick <= high + step / 2; tick += step) ticks.push(Number(tick.toFixed(4)));
  return { low, high, ticks };
}

function labelIndexes(count: number): number[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  return [0, Math.round((count - 1) / 2), count - 1];
}

function useChartTouch(count: number, plotWidth: number, onSelect?: (index: number | null) => void) {
  const latest = useRef({ count, plotWidth, onSelect });
  latest.current = { count, plotWidth, onSelect };
  return useMemo(() => {
    const pick = (x: number) => {
      const { count: n, plotWidth: w, onSelect: select } = latest.current;
      if (n === 0 || w <= 0) return;
      select?.(Math.max(0, Math.min(n - 1, Math.floor((x / w) * n))));
    };
    let start = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Only claim horizontal drags, so the page still scrolls vertically.
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: (event) => {
        start = event.nativeEvent.locationX;
        pick(start);
      },
      onPanResponderMove: (_, gesture) => pick(start + gesture.dx),
      onPanResponderRelease: () => latest.current.onSelect?.(null),
      onPanResponderTerminate: () => latest.current.onSelect?.(null),
    });
  }, []);
}

/**
 * Chart props are equal when every value is identical, with arrays compared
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

export interface ChartProps {
  labels: string[];
  height?: number;
  selected?: number | null;
  onSelect?: (index: number | null) => void;
  accessibilityLabel: string;
  formatTick?: (value: number) => string;
}

interface LineChartProps extends ChartProps {
  /** The 2px ink line. */
  values: number[];
  /** Raw readings drawn as muted dots behind the line. */
  dots?: number[];
  /** A second series on the same scale, drawn dashed and muted. */
  compare?: number[];
  /** Dashed reference such as the 100 start of period. */
  baseline?: number;
}

interface BarChartProps extends ChartProps {
  /** Null leaves a stub: the period has nothing to score. */
  values: Array<number | null>;
  barColor: (value: number, index: number) => string;
  /** Dashed target line. */
  target?: number;
  max?: number;
}

type FrameProps = ChartProps & {
  count: number;
  scale: ReturnType<typeof scaleFor>;
  render: (geometry: {
    plotWidth: number;
    plotHeight: number;
    x: (index: number) => number;
    y: (value: number) => number;
  }) => ReactNode;
};

function Frame({
  count,
  scale,
  labels,
  height = 210,
  onSelect,
  accessibilityLabel,
  formatTick = (value) => String(value),
  render,
}: FrameProps) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const plotHeight = height - X_LABEL_HEIGHT - PADDING_TOP;
  const touch = useChartTouch(count, plotWidth, onSelect);
  const x = (index: number) => ((index + 0.5) * plotWidth) / Math.max(1, count);
  const y = (value: number) =>
    PADDING_TOP + plotHeight - ((value - scale.low) / (scale.high - scale.low)) * plotHeight;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height }}
      {...touch.panHandlers}
    >
      {width > 0 ? (
        // Touches go to the wrapper so locationX is relative to the plot.
        <View pointerEvents="none">
          <Svg width={width} height={height}>
            {scale.ticks.map((tick) => (
              <Line key={`grid-${tick}`} x1={0} x2={plotWidth} y1={y(tick)} y2={y(tick)} stroke={colors.hairline} />
            ))}
            {scale.ticks.map((tick) => (
              <SvgText key={`tick-${tick}`} x={width} y={y(tick) + 4} fontSize={11} fill={colors.ink2} textAnchor="end">
                {formatTick(tick)}
              </SvgText>
            ))}
            {render({ plotWidth, plotHeight, x, y })}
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
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

export const LineChart = memo(function LineChart({ values, dots, compare, baseline, selected, ...frame }: LineChartProps) {
  const { colors } = useTheme();
  const scale = scaleFor([...values, ...(dots ?? []), ...(compare ?? [])], baseline === undefined ? [] : [baseline], false);
  return (
    <Frame
      {...frame}
      count={values.length}
      scale={scale}
      render={({ plotWidth, plotHeight, x, y }) => {
        if (values.length === 0) return null;
        const line = values.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(value)}`).join(' ');
        const floor = PADDING_TOP + plotHeight;
        const area = `${line} L${x(values.length - 1)} ${floor} L${x(0)} ${floor} Z`;
        const index = selected ?? values.length - 1;
        return (
          <>
            <Path d={area} fill={colors.ink} fillOpacity={0.05} />
            {baseline === undefined ? null : (
              <Line x1={0} x2={plotWidth} y1={y(baseline)} y2={y(baseline)} stroke={colors.ink3} strokeDasharray="3 4" />
            )}
            {dots?.map((value, i) => <Circle key={i} cx={x(i)} cy={y(value)} r={2.5} fill={colors.ink3} />)}
            {compare?.length ? (
              <>
                <Path
                  d={compare.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i)} ${y(value)}`).join(' ')}
                  stroke={colors.ink2}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  fill="none"
                  strokeLinejoin="round"
                />
                {compare[index] === undefined ? null : (
                  <Circle cx={x(index)} cy={y(compare[index])} r={3} fill={colors.ink2} />
                )}
              </>
            ) : null}
            <Path d={line} stroke={colors.ink} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {selected === null || selected === undefined ? null : (
              <Line x1={x(index)} x2={x(index)} y1={PADDING_TOP} y2={floor} stroke={colors.strong} />
            )}
            {values[index] === undefined ? null : (
              <Circle cx={x(index)} cy={y(values[index])} r={4.5} fill={colors.ink} stroke={colors.canvas} strokeWidth={2} />
            )}
          </>
        );
      }}
    />
  );
}, sameChartProps);

export const BarChart = memo(function BarChart({ values, barColor, target, max, selected, ...frame }: BarChartProps) {
  const { colors } = useTheme();
  const present = values.filter((value): value is number => value !== null);
  const scale = scaleFor(present, [target, max].filter((v): v is number => v !== undefined), true);
  return (
    <Frame
      {...frame}
      count={values.length}
      scale={scale}
      render={({ plotWidth, x, y }) => {
        const slot = plotWidth / Math.max(1, values.length);
        const barWidth = Math.max(1, Math.min(18, slot - 2));
        return (
          <>
            {selected === null || selected === undefined ? null : (
              <Rect x={x(selected) - slot / 2} y={PADDING_TOP} width={slot} height={y(0) - PADDING_TOP} fill={colors.sunken} />
            )}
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
          </>
        );
      }}
    />
  );
}, sameChartProps);
