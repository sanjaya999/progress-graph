/** The Overview hero: Momentum Index or Period Score over a chosen range, raced against its ghost. */
import { getPeriodStartDateKey, weightedRate } from '@progress-graph/core';
import type { AnalyticsRange, Cadence, GhostComparison, MomentumPoint } from '@progress-graph/core';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { BarChart, LineChart } from '../components/charts';
import { ErrorBanner, Loading, Pill, PillRow, Row, Segmented, T } from '../components/ui';
import { api } from '../lib/api';
import type { Analytics } from '../lib/api';
import { leadSign, leadText } from '../lib/chartGeometry';
import type { LeadSign } from '../lib/chartGeometry';
import { TREND_LABEL, shortDate, signedDelta, trendOf } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useResource } from '../lib/hooks';
import { scoreColor } from '../lib/palette';
import { STORAGE_KEYS, readJson, writeJson } from '../lib/storage';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { StreakCounter } from './StreakCounter';

type Metric = 'momentum' | 'score';
type ReadyGhost = Extract<GhostComparison, { available: true }>;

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

/** Mean score of the later half of the window minus the earlier half, in points. */
function scoreDelta(points: MomentumPoint[]): number {
  const rates = points.flatMap((point) => (point.completionRate === null ? [] : [point.completionRate]));
  if (rates.length < 2) return 0;
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const half = Math.floor(rates.length / 2);
  return mean(rates.slice(-half)) - mean(rates.slice(0, half));
}

/**
 * Shared by every mounted ProgressChart, so a tap on one updates the others.
 * Storage is read once; a tap that lands before the read finishes wins.
 */
let ghostPreference: boolean | undefined;
let ghostLoad: Promise<void> | undefined;
const ghostListeners = new Set<() => void>();

function setGhostPreference(next: boolean) {
  ghostPreference = next;
  for (const listener of ghostListeners) listener();
}

function subscribeGhost(listener: () => void) {
  ghostListeners.add(listener);
  ghostLoad ??= readJson<boolean>(STORAGE_KEYS.chartGhost).then((stored) => {
    if (ghostPreference === undefined) setGhostPreference(stored !== false);
  });
  return () => {
    ghostListeners.delete(listener);
  };
}

const ghostSnapshot = () => ghostPreference ?? true;

function useGhostPreference(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribeGhost, ghostSnapshot);
  const set = useCallback((next: boolean) => {
    setGhostPreference(next);
    void writeJson(STORAGE_KEYS.chartGhost, next);
  }, []);
  return [on, set];
}

/** "↑ +22.0 Climbing": the change in its status color, the word in secondary ink, on a hairline pill. */
export function TrendBadge({ delta, unit = '' }: { delta: number; unit?: string }) {
  const { colors } = useTheme();
  const trend = trendOf(delta);
  const ink = { climbing: colors.done, steady: colors.semi, declining: colors.miss }[trend];
  const Icon = { climbing: ArrowUp, steady: Minus, declining: ArrowDown }[trend];
  return (
    <Row
      style={{
        gap: SPACE.xs,
        height: CONTROL.buttonSmall,
        paddingHorizontal: SPACE.md,
        borderRadius: RADIUS.pill,
        borderWidth: HAIRLINE,
        borderColor: colors.hairline,
      }}
    >
      <Icon size={14} color={ink} strokeWidth={2.5} />
      <T variant="strong" color={ink} style={{ fontVariant: ['tabular-nums'] }}>
        {`${signedDelta(delta)}${unit}`}
      </T>
      <T variant="label">{TREND_LABEL[trend]}</T>
    </Row>
  );
}

function GhostGlyph({ color }: { color: string }) {
  return (
    <Svg width={14} height={14}>
      <Line x1={0} x2={14} y1={7} y2={7} stroke={color} strokeWidth={1.5} strokeDasharray="3.2 2.2" />
    </Svg>
  );
}

/** "+4.5 ahead" in done or miss; "Level" stays neutral. */
function Lead({ lead, digits, unit }: { lead: number; digits: number; unit?: string }) {
  const { colors } = useTheme();
  const { sign, text } = leadText(lead, digits, unit);
  return <Text style={sign === 0 ? undefined : { color: sign > 0 ? colors.done : colors.miss }}>{text}</Text>;
}

const WEEK_KEY = /^\d{4}-W\d{2}$/;

/**
 * Axis label for a period key: weekly keys read as dates, not week numbers.
 * Reads the key's own shape, since a kept-previous chart can hold daily keys
 * after the cadence switches to weekly.
 */
function axisLabel(periodKey: string, label: string): string {
  return WEEK_KEY.test(periodKey) ? shortDate(getPeriodStartDateKey(periodKey, 'weekly')) : label;
}

/**
 * The hero readout and the chart, which are all that scrubbing changes. The
 * controls and streak arrive as elements built by the parent, so a scrub
 * re-renders this component without touching them.
 */
export function MomentumScrubber({
  metric,
  data,
  placeholder,
  range,
  resetKey,
  ghostOn = false,
  ghostHint = null,
  failed = false,
  streak,
  controls,
}: {
  metric: Metric;
  data: Analytics | undefined;
  /** `data` belongs to the previous key while the new one loads. */
  placeholder: boolean;
  range: AnalyticsRange;
  /** Selection clears when this changes. */
  resetKey: string;
  ghostOn?: boolean;
  /** Why the ghost is missing, or null when it isn't. */
  ghostHint?: string | null;
  /** The first load failed; the error banner in `controls` says so. */
  failed?: boolean;
  streak?: ReactNode;
  controls?: ReactNode;
}) {
  const { colors } = useTheme();
  const [selection, setSelection] = useState<{ key: string; index: number | null }>({ key: resetKey, index: null });
  // Derived instead of reset in an effect, so a new range never renders a stale selection.
  const selected = selection.key === resetKey ? selection.index : null;
  const barColor = useCallback((value: number) => scoreColor(colors, value), [colors]);

  const ghost: ReadyGhost | null = data?.ghost?.available ? data.ghost : null;
  /** The ghost being drawn, if any. A stale chart races nothing until its own data lands. */
  const racing = ghostOn && !placeholder ? ghost : null;
  const showGhost = racing !== null;
  const series = useMemo(() => {
    const points = data?.points ?? [];
    const pick = (point: { index: number | null; completionRate: number | null }) =>
      metric === 'momentum' ? point.index : point.completionRate;
    return {
      points,
      labels: points.map((p) => axisLabel(p.periodKey, p.label)),
      current: points.map(pick),
      ghost: ghost?.points.map(pick),
      ghostLabels: ghost?.points.map((p) => axisLabel(p.periodKey, p.label)) ?? [],
    };
  }, [data, ghost, metric]);

  // The select handler stays stable across renders, so the chart never redraws for a new callback.
  const latest = useRef({ resetKey, series, showGhost });
  latest.current = { resetKey, series, showGhost };
  const previous = useRef<{ index: number | null; sign: LeadSign }>({ index: null, sign: 0 });
  const onSelect = useCallback((index: number | null) => {
    const { resetKey: key, series: s, showGhost: racing } = latest.current;
    setSelection({ key, index });
    if (index === null) {
      previous.current = { index: null, sign: 0 };
      return;
    }
    const sign = racing ? leadSign(s.current[index] ?? null, s.ghost?.[index] ?? null) : 0;
    const flipped = sign !== 0 && previous.current.sign !== 0 && sign !== previous.current.sign;
    if (previous.current.index === null || flipped) haptics.tap();
    previous.current = { index, sign: sign === 0 ? previous.current.sign : sign };
  }, []);

  const summary = data?.summary;
  const { points, labels } = series;
  const point = selected === null ? undefined : points[selected];
  const delta = metric === 'momentum' ? (summary ? summary.currentIndex - summary.startIndex : 0) : scoreDelta(points);
  // Summaries cached before 1.2 have no weighted rate, so derive it from the points.
  const score = point
    ? point.completionRate
    : summary?.weightedCompletionRate === undefined
      ? weightedRate(points)
      : summary.weightedCompletionRate;
  const figure =
    metric === 'momentum'
      ? (point?.index ?? summary?.currentIndex)?.toFixed(1) ?? '—'
      : score === null
        ? '—'
        : `${Math.round(score)}%`;

  const format = (value: number) => (metric === 'momentum' ? value.toFixed(1) : `${Math.round(value)}%`);
  const digits = metric === 'momentum' ? 1 : 0;
  const unit = metric === 'momentum' ? '' : ' pts';
  let caption: ReactNode;
  if (point && selected !== null) {
    const now = series.current[selected];
    const then = showGhost ? series.ghost?.[selected] ?? null : null;
    caption =
      now !== null && then !== null ? (
        <>
          {`${labels[selected]} vs ${series.ghostLabels[selected]} · ${format(now)} vs ${format(then)} · `}
          <Lead lead={now - then} digits={digits} unit={unit} />
        </>
      ) : (
        `${labels[selected]} · ${point.completionRate === null ? 'nothing scored' : `score ${Math.round(point.completionRate)}%`}`
      );
  } else if (racing && metric === 'momentum') {
    caption = (
      <>
        {`Ghost ${racing.summary.ghostIndex.toFixed(1)} · `}
        <Lead lead={racing.summary.lead} digits={1} />
      </>
    );
  } else if (racing && racing.summary.ghostScore !== null && racing.summary.scoreLead !== null) {
    caption = (
      <>
        {`Ghost ${Math.round(racing.summary.ghostScore)}% · `}
        <Lead lead={racing.summary.scoreLead} digits={0} unit=" pts" />
      </>
    );
  } else if (ghostOn && ghostHint && !placeholder) {
    caption = ghostHint;
  } else if (metric === 'momentum') {
    caption = labels[0] ? `100 = start of period (${labels[0]})` : ' ';
  } else {
    caption = 'Weighted share of goals completed';
  }

  const restIndex = racing?.summary.comparedOffset;
  const ghostNote = !racing
    ? ''
    : metric === 'momentum'
      ? `, ghost ${racing.summary.ghostIndex.toFixed(1)}`
      : racing.summary.ghostScore === null
        ? ''
        : `, ghost ${format(racing.summary.ghostScore)}`;

  return (
    <>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 12, gap: 12 }}>
        <Row style={{ gap: 12, flexWrap: 'wrap' }}>
          <T variant="hero">{figure}</T>
          {data ? <TrendBadge delta={delta} unit={metric === 'score' ? ' pts' : ''} /> : null}
        </Row>
        {streak}
        <T variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
          {caption}
        </T>
      </View>

      {controls}

      <View style={{ paddingHorizontal: GUTTER, paddingTop: 8, minHeight: 220 }}>
        {!data ? (
          failed ? null : <Loading />
        ) : metric === 'momentum' ? (
          <LineChart
            values={series.current as number[]}
            labels={labels}
            baseline={100}
            ghost={series.ghost}
            showGhost={showGhost}
            restIndex={restIndex}
            selected={selected}
            onSelect={onSelect}
            accessibilityLabel={`Momentum Index chart, ${range} range, now ${data.summary.currentIndex.toFixed(1)}${ghostNote}`}
          />
        ) : (
          <BarChart
            values={series.current}
            labels={labels}
            max={100}
            barColor={barColor}
            ghost={series.ghost}
            showGhost={showGhost}
            restIndex={restIndex}
            selected={selected}
            onSelect={onSelect}
            accessibilityLabel={`Period Score chart, ${range} range, score ${figure}${ghostNote}`}
          />
        )}
      </View>
    </>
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
  const [ghostOn, setGhostOn] = useGhostPreference();

  // Switching range, cadence or collection keeps the last chart up until the new one loads.
  const key = `chart:${today}:${range}:${cadence}:${collectionId ?? 'all'}`;
  const { data, error, reload, placeholder } = useResource(
    key,
    () => api.analytics({ range, cadence, collectionId, dateKey: today }),
    { keepPrevious: true },
  );

  // `version` changes after a check-in on this screen.
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);

  // Payloads cached before 1.2 have no ghost at all: no chip hint for those.
  const ghost = data?.ghost;
  const ghostAvailable = !placeholder && ghost?.available === true;
  const rangeLabel = RANGES.find((option) => option.value === range)?.label ?? range;
  const ghostHint =
    !ghost || ghost.available
      ? null
      : ghost.reason === 'all_range'
        ? 'Ghost needs 7D, 30D or 90D'
        : `Ghost needs ${rangeLabel} of history`;

  return (
    <View>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 8 }}>
        <Segmented options={METRICS} value={metric} onChange={setMetric} />
      </View>

      <MomentumScrubber
        metric={metric}
        data={data}
        placeholder={placeholder}
        range={range}
        resetKey={`${key}:${metric}`}
        ghostOn={ghostOn}
        ghostHint={ghostHint}
        failed={error !== null}
        streak={streak === undefined ? null : <StreakCounter streak={streak} />}
        controls={
          <>
            <PillRow
              options={RANGES}
              value={range}
              onChange={setRange}
              trailing={
                <Pill
                  label="Ghost"
                  selected={ghostOn && ghostAvailable}
                  disabled={!ghostAvailable}
                  onPress={() => setGhostOn(!ghostOn)}
                  leading={(color) => <GhostGlyph color={color} />}
                />
              }
            />
            <ErrorBanner message={error} onRetry={reload} />
          </>
        }
      />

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
