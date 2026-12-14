import type { AnalyticsRange, CadenceBreakdown, WeekdayPatternPoint } from '@progress-graph/core';
import { router } from 'expo-router';
import { Calendar } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { CalendarModal } from '../../src/components/CalendarModal';
import { BarChart, LineChart } from '../../src/components/charts';
import { DetailRow } from '../../src/components/DetailRow';
import { Screen } from '../../src/components/Screen';
import { Divider, EmptyState, ErrorBanner, ListRow, Loading, Pill, PillRow, Row, Section, Sheet, T } from '../../src/components/ui';
import { CollectionBars } from '../../src/features/analytics/CollectionBars';
import { Heatmap } from '../../src/features/analytics/Heatmap';
import { OutcomeBar } from '../../src/features/analytics/OutcomeBar';
import { PeriodSummary, periodBounds, periodLabel } from '../../src/features/analytics/PeriodSummary';
import type { Period } from '../../src/features/analytics/PeriodSummary';
import { CollectionFilter } from '../../src/features/collections/CollectionFilter';
import { useCollections } from '../../src/features/collections/useCollections';
import { MomentumScrubber, RANGES } from '../../src/features/ProgressChart';
import { useStreak } from '../../src/features/useStreaks';
import { api } from '../../src/lib/api';
import { formatAmount, formatNumber, longDate, shortDate } from '../../src/lib/format';
import { useResource, useToday } from '../../src/lib/hooks';
import { scoreColor } from '../../src/lib/palette';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, RADIUS } from '../../src/lib/tokens';

function CadenceRow({ label, data }: { label: string; data: CadenceBreakdown }) {
  const { colors, surfaces } = useTheme();
  const segments = [
    { count: data.doneCount, color: colors.done },
    { count: data.semiDoneCount, color: colors.semi },
    { count: data.notDoneCount, color: colors.miss },
    { count: data.pendingCount, color: surfaces.sunken },
  ].filter((segment) => segment.count > 0);
  const delta = data.delta > 0 ? `+${data.delta}` : data.delta < 0 ? `−${Math.abs(data.delta)}` : '0';

  return (
    <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="strong">{label}</T>
        <T variant="heading">{data.completionRate === null ? '—' : `${Math.round(data.completionRate)}%`}</T>
      </Row>
      <Row style={{ gap: 2, height: 10, borderRadius: RADIUS.pill, overflow: 'hidden', backgroundColor: surfaces.sunken }}>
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

/** Hoisted, so the calorie chart's memoized bars keep the same formatter. */
const calorieTick = (value: number) => (value >= 1000 ? `${value / 1000}k` : String(value));

function weekdayHeadline(days: WeekdayPatternPoint[], selected: number | null): string {
  const picked = selected === null ? undefined : days[selected];
  if (picked) {
    return picked.avgCompletionRate === null
      ? `${picked.label} · nothing scored`
      : `${picked.label} · ${Math.round(picked.avgCompletionRate)}% average over ${picked.sampleDays} ${picked.sampleDays === 1 ? 'day' : 'days'}`;
  }
  const best = days.reduce<WeekdayPatternPoint | undefined>(
    (top, day) => ((day.avgCompletionRate ?? -1) > (top?.avgCompletionRate ?? -1) ? day : top),
    undefined,
  );
  return best ? `Strongest on ${best.label} at ${Math.round(best.avgCompletionRate!)}%` : ' ';
}

export default function Analytics() {
  const today = useToday();
  const { colors } = useTheme();
  const { preferences } = usePreferences();
  const showNutrition = preferences.nutritionEnabled;
  const [selected, setSelected] = useState<string | undefined>();
  const [comparing, setComparing] = useState(false);
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [calorieIndex, setCalorieIndex] = useState<number | null>(null);
  const [weightIndex, setWeightIndex] = useState<number | null>(null);
  const [weekdayIndex, setWeekdayIndex] = useState<number | null>(null);
  // A date or week picked from the calendar replaces the range view.
  const [period, setPeriod] = useState<Period | null>(null);
  const [picking, setPicking] = useState(false);
  const bounds = period ? periodBounds(period, today) : null;
  const analytics = useResource(
    `analytics:${today}:${period ? `${period.mode}:${bounds?.start}` : range}:${selected ?? 'all'}`,
    () =>
      // 30 days ending just after the period always covers a whole week.
      api.analytics({ range: bounds ? '30d' : range, collectionId: selected, dateKey: bounds?.asOf ?? today }),
    // Changing range, collection or period keeps the page up until the new figures load.
    { keepPrevious: true },
  );
  const data = analytics.data;
  const collections = useCollections(today);
  const { streak, reload: reloadStreak } = useStreak(today, selected, collections.data?.collections);
  const scored = data?.points.some((point) => point.completionRate !== null) ?? false;
  const weekdays = data?.weekdayPattern ?? [];
  const outcomes = data?.outcomeDistribution;
  const notes = data?.dailyNotes.filter((note) => note.content.trim() || note.gratitude?.trim()) ?? [];
  const comparison = data?.collectionSummaries ?? [];

  const nutrition = data?.nutritionTrend ?? [];
  const logged = nutrition.filter((point) => point.calories > 0);
  const averageCalories = logged.length ? logged.reduce((sum, p) => sum + p.calories, 0) / logged.length : null;
  const target = nutrition.at(-1)?.calorieTarget;
  const caloriePoint = calorieIndex === null ? undefined : nutrition[calorieIndex];
  // Stable callbacks, so scrubbing one chart never redraws the bars of another.
  const scoreBar = useCallback((value: number) => scoreColor(colors, value), [colors]);
  const calorieBar = useCallback(
    (value: number) => (target !== undefined && value > target ? colors.miss : colors.ink),
    [colors, target],
  );

  const weights = data?.weightSeries ?? [];
  const weightPoint = weightIndex === null ? weights.at(-1) : weights[weightIndex];

  return (
    <>
      <Screen
        title="Analytics"
        refreshing={analytics.refreshing}
        onRefresh={() => {
          analytics.refresh();
          collections.reload();
          reloadStreak();
        }}
      >
        <CollectionFilter collections={collections.data?.collections} value={selected} onChange={setSelected} />
        <PillRow
          options={RANGES}
          value={period ? null : range}
          onChange={(next) => {
            setPeriod(null);
            setRange(next);
            setCalorieIndex(null);
            setWeightIndex(null);
          }}
          trailing={
            <Pill
              label={period ? periodLabel(period, today) : 'Calendar'}
              selected={period !== null}
              leading={(ink) => <Calendar size={14} color={ink} strokeWidth={2} />}
              onPress={() => setPicking(true)}
            />
          }
        />
        <ErrorBanner message={analytics.error} onRetry={analytics.reload} />
        {!data || (period && analytics.placeholder) ? (
          analytics.error ? null : (
            <Loading />
          )
        ) : period ? (
          <PeriodSummary
            key={`${period.mode}:${bounds?.start}`}
            data={data}
            period={period}
            today={today}
            showNutrition={showNutrition}
            onClear={() => setPeriod(null)}
          />
        ) : (
          <>
            <T variant="label" style={{ paddingHorizontal: GUTTER, paddingTop: 8 }}>Momentum Index</T>
            <MomentumScrubber
              data={data}
              placeholder={analytics.placeholder}
              metric="momentum"
              resetKey={`${today}:${range}:${selected ?? 'all'}`}
              range={range}
            />
            <Row style={{ paddingHorizontal: GUTTER, paddingVertical: 16, gap: 12 }}>
              {[
                { label: 'Average score', value: scored ? `${Math.round(data.summary.avgCompletionRate)}%` : '—' },
                { label: 'Streak', value: streak ? `${streak.current}d` : '—' },
                { label: 'Best streak', value: streak ? `${streak.best}d` : '—' },
              ].map(({ label, value }) => (
                <View key={label} style={{ flex: 1, gap: 2 }}>
                  <T variant="heading" numberOfLines={1} adjustsFontSizeToFit>{value}</T>
                  <T variant="caption">{label}</T>
                </View>
              ))}
            </Row>
            <Divider />
            {data.heatmap?.length || weekdays.length ? (
              <DetailRow title="Consistency">
                {data.heatmap?.length ? (
                  <>
                    <Divider />
                    <Section title="90-day consistency">
                      <View style={{ paddingHorizontal: GUTTER, paddingBottom: 20 }}>
                        <Heatmap cells={data.heatmap} />
                      </View>
                    </Section>
                  </>
                ) : null}

                {weekdays.length > 0 ? (
                  <>
                    <Divider />
                    <Section title="Day of week">
                      <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 20 }}>
                        {weekdays.every((day) => day.avgCompletionRate === null) ? (
                          <EmptyState text="Nothing scored in this range yet." />
                        ) : (
                          <>
                            <T variant="label">{weekdayHeadline(weekdays, weekdayIndex)}</T>
                            <BarChart
                              height={170}
                              values={weekdays.map((day) => day.avgCompletionRate)}
                              labels={weekdays.map((day) => day.label)}
                              max={100}
                              barColor={scoreBar}
                              selected={weekdayIndex}
                              onSelect={setWeekdayIndex}
                              accessibilityLabel="Average score for each day of the week, Monday to Sunday"
                            />
                          </>
                        )}
                      </View>
                    </Section>
                  </>
                ) : null}
              </DetailRow>
            ) : null}
            {comparison.length ? (
              <>
                <ListRow title="Collections" onPress={() => setComparing(true)} />
                {comparing ? (
                  <Sheet visible title="Collections" onClose={() => setComparing(false)}>
                    <View style={{ marginHorizontal: -GUTTER }}>
                      <CollectionBars
                        collections={comparison}
                        selected={selected}
                        onOpen={(id) => {
                          setComparing(false);
                          router.push(`/collection/${encodeURIComponent(id)}`);
                        }}
                      />
                    </View>
                  </Sheet>
                ) : null}
              </>
            ) : null}
            <DetailRow title="Outcomes">
              {outcomes ? (
                <>
                  <Divider />
                  <Section title="Weighted outcomes">
                    <View style={{ paddingHorizontal: GUTTER, paddingBottom: 20 }}>
                      {outcomes.doneCount + outcomes.semiDoneCount + outcomes.notDoneCount === 0 ? (
                        <EmptyState text="Nothing scored in this range yet." />
                      ) : (
                        <OutcomeBar outcomes={outcomes} />
                      )}
                    </View>
                  </Section>
                </>
              ) : null}

              <Divider />
              <Section title="By cadence">
                <CadenceRow label="Daily" data={data.summary.cadenceBreakdown.daily} />
                <Divider inset={GUTTER} />
                <CadenceRow label="Weekly" data={data.summary.cadenceBreakdown.weekly} />
                <Divider inset={GUTTER} />
                <CadenceRow label="Monthly" data={data.summary.cadenceBreakdown.monthly} />
              </Section>
            </DetailRow>
            {showNutrition ? (
              <DetailRow title="Nutrition">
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
                          barColor={calorieBar}
                          formatTick={calorieTick}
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
              </DetailRow>
            ) : null}
            <DetailRow title="Journal">
              {notes.length === 0 ? (
                <EmptyState text="No entries in this range." />
              ) : (
                notes.map((note) => (
                  <View key={note.dateKey}>
                    <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 4 }}>
                      <T variant="label">{longDate(note.dateKey)}</T>
                      {note.content.trim() ? <T>{note.content}</T> : null}
                      {note.gratitude?.trim() ? <T muted>Grateful for {note.gratitude}</T> : null}
                    </View>
                    <Divider inset={GUTTER} />
                  </View>
                ))
              )}
            </DetailRow>
          </>
        )}
      </Screen>
      {picking ? (
        <CalendarModal
          allowWeek
          selected={period?.dateKey ?? today}
          initialMode={period?.mode ?? 'day'}
          today={today}
          onSelect={(dateKey, mode) => setPeriod({ dateKey, mode })}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}
