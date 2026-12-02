import type { AnalyticsRange, CadenceBreakdown } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { BarChart, LineChart } from '../../src/components/charts';
import { Screen } from '../../src/components/Screen';
import { Divider, EmptyState, ErrorBanner, GUTTER, Loading, PillRow, Row, Section, T } from '../../src/components/ui';
import { RANGES, TrendBadge } from '../../src/features/ProgressChart';
import { api } from '../../src/lib/api';
import { formatAmount, formatNumber, longDate, shortDate } from '../../src/lib/format';
import { useResource, useToday } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';

function CadenceRow({ label, data }: { label: string; data: CadenceBreakdown }) {
  const { colors } = useTheme();
  const segments = [
    { count: data.doneCount, color: colors.done },
    { count: data.semiDoneCount, color: colors.semi },
    { count: data.notDoneCount, color: colors.miss },
    { count: data.pendingCount, color: colors.sunken },
  ].filter((segment) => segment.count > 0);
  const delta = data.delta > 0 ? `+${data.delta}` : data.delta < 0 ? `−${Math.abs(data.delta)}` : '0';

  return (
    <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="strong">{label}</T>
        <T variant="heading">{data.completionRate === null ? '—' : `${Math.round(data.completionRate)}%`}</T>
      </Row>
      <Row style={{ gap: 2, height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.sunken }}>
        {segments.map((segment, i) => (
          <View key={i} style={{ flex: segment.count, height: 10, backgroundColor: segment.color }} />
        ))}
      </Row>
      <T variant="caption">
        {`✓ ${data.doneCount} done · ◐ ${data.semiDoneCount} semi · ✕ ${data.notDoneCount} missed · ${data.pendingCount} open · ${delta} points`}
      </T>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T variant="title" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T variant="caption">{label}</T>
    </View>
  );
}

export default function Analytics() {
  const today = useToday();
  const { colors } = useTheme();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [calorieIndex, setCalorieIndex] = useState<number | null>(null);
  const [weightIndex, setWeightIndex] = useState<number | null>(null);
  const analytics = useResource(`analytics:${today}:${range}`, () => api.analytics({ range, dateKey: today }));
  const data = analytics.data;

  const nutrition = data?.nutritionTrend ?? [];
  const logged = nutrition.filter((point) => point.calories > 0);
  const averageCalories = logged.length ? logged.reduce((sum, p) => sum + p.calories, 0) / logged.length : null;
  const target = nutrition.at(-1)?.calorieTarget;
  const caloriePoint = calorieIndex === null ? undefined : nutrition[calorieIndex];

  const weights = data?.weightSeries ?? [];
  const weightPoint = weightIndex === null ? weights.at(-1) : weights[weightIndex];

  return (
    <Screen title="Analytics" refreshing={analytics.refreshing} onRefresh={analytics.refresh}>
      <PillRow
        options={RANGES}
        value={range}
        onChange={(next) => {
          setRange(next);
          setCalorieIndex(null);
          setWeightIndex(null);
        }}
      />
      <ErrorBanner message={analytics.error} onRetry={analytics.reload} />
      {!data ? (
        analytics.error ? null : (
          <Loading />
        )
      ) : (
        <>
          <View style={{ paddingHorizontal: GUTTER, paddingVertical: 16, gap: 16 }}>
            <Row style={{ gap: 12, flexWrap: 'wrap' }}>
              <T variant="hero">
                {data.points.some((point) => point.completionRate !== null)
                  ? `${Math.round(data.summary.avgCompletionRate)}%`
                  : '—'}
              </T>
              <TrendBadge delta={data.summary.netDelta} />
            </Row>
            <T variant="label">Average score per scored period, with net momentum change</T>
            <Row style={{ gap: 12 }}>
              <Stat label="Day streak" value={String(data.summary.streakDays)} />
              <Stat label="Done" value={String(data.summary.totalDone)} />
              <Stat label="Semi" value={String(data.summary.totalSemiDone)} />
              <Stat label="Missed" value={String(data.summary.totalNotDone)} />
            </Row>
          </View>

          <Divider />
          <Section title="By cadence">
            <CadenceRow label="Daily" data={data.summary.cadenceBreakdown.daily} />
            <Divider inset={GUTTER} />
            <CadenceRow label="Weekly" data={data.summary.cadenceBreakdown.weekly} />
            <Divider inset={GUTTER} />
            <CadenceRow label="Monthly" data={data.summary.cadenceBreakdown.monthly} />
          </Section>

          <Divider />
          <Section title="Calories vs target">
            <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 20 }}>
              {logged.length === 0 ? (
                <EmptyState text="No food logged in this range." />
              ) : (
                <>
                  <T variant="label">
                    {caloriePoint
                      ? `${shortDate(caloriePoint.dateKey)} · ${formatNumber(caloriePoint.calories)} kcal`
                      : `Average ${formatNumber(averageCalories ?? 0)} kcal on logged days · target ${formatNumber(target ?? 0)}`}
                  </T>
                  <BarChart
                    values={nutrition.map((p) => (p.calories > 0 ? p.calories : null))}
                    labels={nutrition.map((p) => shortDate(p.dateKey))}
                    target={target}
                    barColor={(value) => (target !== undefined && value > target ? colors.miss : colors.ink)}
                    formatTick={(value) => (value >= 1000 ? `${value / 1000}k` : String(value))}
                    selected={calorieIndex}
                    onSelect={setCalorieIndex}
                    accessibilityLabel={`Daily calories against a target of ${target} kilocalories`}
                  />
                  <T variant="caption">Dashed line: current target. Red bars are over it.</T>
                </>
              )}
            </View>
          </Section>

          <Divider />
          <Section title="Body weight">
            <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 20 }}>
              {!weightPoint ? (
                <EmptyState text="No weigh-ins in this range." />
              ) : (
                <>
                  <T variant="label">{`${shortDate(weightPoint.dateKey)} · ${formatAmount(weightPoint.weightKg)} kg · 7-day avg ${weightPoint.movingAvg7d.toFixed(1)} kg`}</T>
                  <LineChart
                    values={weights.map((p) => p.movingAvg7d)}
                    dots={weights.map((p) => p.weightKg)}
                    labels={weights.map((p) => shortDate(p.dateKey))}
                    selected={weightIndex}
                    onSelect={setWeightIndex}
                    accessibilityLabel="Body weight with seven day moving average"
                  />
                  <T variant="caption">Line: 7-day moving average. Dots: weigh-ins.</T>
                </>
              )}
            </View>
          </Section>

          <Divider />
          <Section title="Recent reflections">
            {data.dailyNotes.filter((note) => note.content.trim()).length === 0 ? (
              <EmptyState text="Your daily reflections will collect here." />
            ) : (
              data.dailyNotes
                .filter((note) => note.content.trim())
                .map((note) => (
                  <View key={note.dateKey}>
                    <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 4 }}>
                      <T variant="label">{longDate(note.dateKey)}</T>
                      <T>{note.content}</T>
                    </View>
                    <Divider inset={GUTTER} />
                  </View>
                ))
            )}
          </Section>
        </>
      )}
    </Screen>
  );
}
