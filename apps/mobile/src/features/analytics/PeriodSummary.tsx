/** One inspected day or Mon–Sun week, picked from the Analytics calendar. */
import { addDays, weightedRate } from '@progress-graph/core';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import type { CalendarMode } from '../../components/CalendarModal';
import { BarChart } from '../../components/charts';
import { Button, Divider, EmptyState, Row, Section, T } from '../../components/ui';
import type { Analytics } from '../../lib/api';
import { dateLabel, formatAmount, formatNumber, longDate, longDateLabel, signedDelta, weekLabel, weekStart } from '../../lib/format';
import { scoreColor } from '../../lib/palette';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { Stat } from './Stat';

export interface Period {
  mode: CalendarMode;
  dateKey: string;
}

export function periodBounds({ mode, dateKey }: Period, today: string) {
  const start = mode === 'week' ? weekStart(dateKey) : dateKey;
  const end = mode === 'week' ? addDays(start, 6) : dateKey;
  // The server treats its anchor date as still open, so anchor one day past a
  // finished period to have unlogged goals on its last day scored as missed.
  const after = addDays(end, 1);
  return { start, end, asOf: after < today ? after : today };
}

export function periodLabel({ mode, dateKey }: Period, today: string): string {
  return mode === 'week' ? weekLabel(dateKey, today) : dateLabel(dateKey, today);
}

export function PeriodSummary({
  data,
  period,
  today,
  showNutrition,
  onClear,
}: {
  /** Analytics anchored at `periodBounds(...).asOf`, long enough to cover the period. */
  data: Analytics;
  period: Period;
  today: string;
  showNutrition: boolean;
  onClear: () => void;
}) {
  const { colors } = useTheme();
  // Derived instead of reset in an effect, so a new period never renders a stale selection.
  const periodKey = `${period.mode}:${period.dateKey}`;
  const [selection, setSelection] = useState<{ key: string; index: number | null }>({ key: periodKey, index: null });
  const selected = selection.key === periodKey ? selection.index : null;
  const setSelected = useCallback((index: number | null) => setSelection({ key: periodKey, index }), [periodKey]);
  const barColor = useCallback((value: number) => scoreColor(colors, value), [colors]);
  const { start, end } = periodBounds(period, today);
  const within = (item: { dateKey: string }) => item.dateKey >= start && item.dateKey <= end;

  const week = period.mode === 'week';
  const days = week ? Array.from({ length: 7 }, (_, i) => addDays(start, i)) : [start];
  const byDate = new Map(data.points.map((point) => [point.periodKey, point]));
  const points = days.flatMap((day) => byDate.get(day) ?? []);
  const total = (pick: (point: (typeof points)[number]) => number) => points.reduce((sum, p) => sum + pick(p), 0);
  const score = weightedRate(points);
  const picked = selected === null ? undefined : days[selected];
  const pickedRate = picked ? byDate.get(picked)?.completionRate : undefined;

  const logged = data.nutritionTrend.filter((point) => within(point) && point.calories > 0);
  const calories = logged.length ? logged.reduce((sum, p) => sum + p.calories, 0) / logged.length : null;
  const weight = data.weightSeries.filter(within).at(-1);
  const notes = data.dailyNotes.filter((note) => within(note) && (note.content.trim() || note.gratitude?.trim()));

  return (
    <>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 16, gap: 8 }}>
        <Row style={{ justifyContent: 'space-between', gap: 12 }}>
          <T variant="heading" accessibilityRole="header" style={{ flexShrink: 1 }}>
            {week ? periodLabel(period, today) : longDateLabel(start, today)}
          </T>
          <Button small variant="ghost" label="Clear" onPress={onClear} />
        </Row>
        <Row style={{ flexWrap: 'wrap' }}>
          <Stat label={week ? 'Week score' : 'Day score'} value={score === null ? '—' : `${Math.round(score)}%`} />
          <Stat label="Net change" value={signedDelta(total((p) => p.delta))} />
        </Row>
        <T variant="caption">
          {`✓ ${total((p) => p.doneCount)} done · ◐ ${total((p) => p.semiDoneCount)} semi · ✕ ${total(
            (p) => p.notDoneCount,
          )} missed · ${total((p) => p.pendingCount)} open`}
        </T>
      </View>

      {week ? (
        <>
          <Divider />
          <Section title="Day by day">
            <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 20 }}>
              {score === null ? (
                <EmptyState text="Nothing scored in this week." />
              ) : (
                <>
                  <T variant="label">
                    {picked
                      ? `${longDate(picked)} · ${pickedRate == null ? 'nothing scored' : `score ${Math.round(pickedRate)}%`}`
                      : 'Weighted share of goals completed'}
                  </T>
                  <BarChart
                    height={170}
                    values={days.map((day) => byDate.get(day)?.completionRate ?? null)}
                    labels={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']}
                    max={100}
                    barColor={barColor}
                    selected={selected}
                    onSelect={setSelected}
                    accessibilityLabel="Score for each day of the selected week, Monday to Sunday"
                  />
                </>
              )}
            </View>
          </Section>
        </>
      ) : null}

      {showNutrition ? (
        <>
          <Divider />
          <Section title="Nutrition and weight">
            <View style={{ paddingHorizontal: GUTTER, paddingBottom: 12 }}>
              <Row style={{ flexWrap: 'wrap' }}>
                <Stat
                  label={week ? 'Average kcal on logged days' : 'Calories (kcal)'}
                  value={calories === null ? '—' : formatNumber(calories)}
                />
                <Stat
                  label={week ? 'Last weigh-in this week' : 'Weigh-in'}
                  value={weight ? `${formatAmount(weight.weightKg)} kg` : '—'}
                />
              </Row>
            </View>
          </Section>
        </>
      ) : null}

      <Divider />
      <Section title="Reflections">
        {notes.length === 0 ? (
          <EmptyState text={week ? 'No reflections written this week.' : 'No reflection written that day.'} />
        ) : (
          notes.map((note) => (
            <View key={note.dateKey}>
              <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 4 }}>
                <T variant="label">{longDate(note.dateKey)}</T>
                {note.content.trim() ? <T>{note.content}</T> : null}
                {note.gratitude?.trim() ? <T muted>Grateful for: {note.gratitude}</T> : null}
              </View>
              <Divider inset={GUTTER} />
            </View>
          ))
        )}
      </Section>
    </>
  );
}
