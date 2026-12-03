/** The Overview hero: Momentum Index or Period Score over a chosen range. */
import { getPeriodStartDateKey } from '@progress-graph/core';
import type { AnalyticsRange, Cadence, MomentumPoint } from '@progress-graph/core';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react-native';
import { memo, useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { BarChart, LineChart } from '../components/charts';
import { ErrorBanner, Loading, PillRow, Row, Segmented, T } from '../components/ui';
import { api } from '../lib/api';
import { TREND_LABEL, shortDate, signedDelta, trendOf } from '../lib/format';
import { useResource } from '../lib/hooks';
import { scoreColor } from '../lib/palette';
import { useTheme } from '../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../lib/tokens';
import { StreakCounter } from './StreakCounter';

type Metric = 'momentum' | 'score';

const METRICS = [
  { value: 'momentum', label: 'Momentum Index' },
  { value: 'score', label: 'Period Score' },
] as const;

export const RANGES: ReadonlyArray<{ value: AnalyticsRange; label: string }> = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
];

const CADENCE_OPTIONS = [
  { value: 'all', label: 'All goals' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
] as const;

export function weightedScore(points: MomentumPoint[]): number | null {
  const total = points.reduce((sum, point) => sum + point.totalWeight, 0);
  const earned = points.reduce((sum, point) => sum + point.earnedWeight, 0);
  return total > 0 ? (earned * 100) / total : null;
}

/** Mean score of the later half of the window minus the earlier half, in points. */
function scoreDelta(points: MomentumPoint[]): number {
  const rates = points.flatMap((point) => (point.completionRate === null ? [] : [point.completionRate]));
  if (rates.length < 2) return 0;
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const half = Math.floor(rates.length / 2);
  return mean(rates.slice(-half)) - mean(rates.slice(0, half));
}

export function TrendBadge({ delta, unit = '' }: { delta: number; unit?: string }) {
  const { colors } = useTheme();
  const trend = trendOf(delta);
  const ink = { climbing: colors.done, steady: colors.semi, declining: colors.miss }[trend];
  const wash = { climbing: colors.doneSoft, steady: colors.semiSoft, declining: colors.missSoft }[trend];
  const Icon = { climbing: ArrowUp, steady: Minus, declining: ArrowDown }[trend];
  return (
    <Row style={{ gap: SPACE.xs, height: 30, paddingHorizontal: SPACE.md, borderRadius: RADIUS.pill, backgroundColor: wash }}>
      <Icon size={14} color={ink} strokeWidth={2.8} />
      <T variant="label" color={ink} style={{ fontWeight: '700' }}>
        {`${signedDelta(delta)}${unit} ${TREND_LABEL[trend]}`}
      </T>
    </Row>
  );
}

/** Memoized: a check-in tap re-renders the screen, but the chart only when its props change. */
export const ProgressChart = memo(function ProgressChart({
  today,
  version,
  collectionId,
  streak,
}: {
  today: string;
  /** Changes after a check-in, to reload the scores. */
  version: number;
  /** Omitted for the combined graph of every goal. */
  collectionId?: string;
  /** All-time streaks shown beside the headline figure. */
  streak?: { current: number; best: number } | null;
}) {
  const { colors } = useTheme();
  const [metric, setMetric] = useState<Metric>('momentum');
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [cadence, setCadence] = useState<Cadence | 'all'>('all');
  const [selected, setSelected] = useState<number | null>(null);

  // Switching range, cadence or collection keeps the last chart up until the new one loads.
  const { data, error, reload } = useResource(
    `chart:${today}:${range}:${cadence}:${collectionId ?? 'all'}`,
    () => api.analytics({ range, cadence, collectionId, dateKey: today }),
    { keepPrevious: true },
  );
  const barColor = useCallback((value: number) => scoreColor(colors, value), [colors]);

  // `version` changes after a check-in on this screen.
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);
  useEffect(() => setSelected(null), [range, cadence, metric, collectionId]);

  const points = data?.points ?? [];
  const point = selected === null ? undefined : points[selected];
  const delta = metric === 'momentum' ? (data ? data.summary.currentIndex - data.summary.startIndex : 0) : scoreDelta(points);
  const score = point ? point.completionRate : weightedScore(points);
  const figure =
    metric === 'momentum'
      ? (point?.index ?? data?.summary.currentIndex)?.toFixed(1) ?? '—'
      : score === null
        ? '—'
        : `${Math.round(score)}%`;
  const axisCadence = cadence === 'all' ? 'daily' : cadence;
  const labels = points.map((p) =>
    // Weekly keys read as dates on the axis, not as week numbers.
    axisCadence === 'weekly' ? shortDate(getPeriodStartDateKey(p.periodKey, 'weekly')) : p.label,
  );
  const first = points[0];
  const subtitle = point
    ? `${labels[selected!]} · ${point.completionRate === null ? 'nothing scored' : `score ${Math.round(point.completionRate)}%`}`
    : metric === 'momentum'
      ? first
        ? `100 = start of period (${labels[0]})`
        : ' '
      : 'Weighted share of goals completed';

  return (
    <View>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 8, gap: 12 }}>
        <Segmented options={METRICS} value={metric} onChange={setMetric} />
        <Row style={{ gap: 12, flexWrap: 'wrap' }}>
          <T variant="hero">{figure}</T>
          {data ? <TrendBadge delta={delta} unit={metric === 'score' ? ' pts' : ''} /> : null}
        </Row>
        {streak === undefined ? null : <StreakCounter streak={streak} />}
        <T variant="label">{subtitle}</T>
      </View>

      <PillRow options={RANGES} value={range} onChange={setRange} />

      <ErrorBanner message={error} onRetry={reload} />
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 8, minHeight: 220 }}>
        {!data ? (
          error ? null : (
            <Loading />
          )
        ) : metric === 'momentum' ? (
          <LineChart
            values={points.map((p) => p.index)}
            labels={labels}
            baseline={100}
            selected={selected}
            onSelect={setSelected}
            accessibilityLabel={`Momentum Index chart, ${range} range, now ${data.summary.currentIndex.toFixed(1)}`}
          />
        ) : (
          <BarChart
            values={points.map((p) => p.completionRate)}
            labels={labels}
            max={100}
            barColor={barColor}
            selected={selected}
            onSelect={setSelected}
            accessibilityLabel={`Period Score chart, ${range} range, score ${figure}`}
          />
        )}
      </View>
      {/* Always laid out, so switching metric never moves the rows below. */}
      <View
        style={{ opacity: metric === 'score' ? 1 : 0 }}
        accessibilityElementsHidden={metric !== 'score'}
        importantForAccessibility={metric === 'score' ? 'auto' : 'no-hide-descendants'}
      >
        <Row style={{ gap: 14, paddingHorizontal: GUTTER, paddingTop: 6 }}>
          {[
            { color: colors.done, label: '80% and up' },
            { color: colors.semi, label: '50–79%' },
            { color: colors.miss, label: 'Under 50%' },
          ].map((item) => (
            <Row key={item.label} style={{ gap: 5 }}>
              <View style={{ width: 8, height: 8, borderRadius: RADIUS.mark, backgroundColor: item.color }} />
              <T variant="caption">{item.label}</T>
            </Row>
          ))}
        </Row>
      </View>

      <PillRow options={CADENCE_OPTIONS} value={cadence} onChange={setCadence} />
    </View>
  );
});
