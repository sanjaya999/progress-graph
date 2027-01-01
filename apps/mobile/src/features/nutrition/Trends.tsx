/** Calories and weight over time, in one card with two tabs, and under it what you burn or the weight you aim for. */
import { addDays } from '@progress-graph/core';
import type { NutritionTarget, WeightPoint } from '@progress-graph/core';
import { memo, useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GraphCard, RangeRow, useCardWidth } from '../../components/graph/GraphCard';
import { LineGraph } from '../../components/graph/LineGraph';
import { MaterialSymbol } from '../../components/MaterialSymbol';
import { TextTabs } from '../../components/TextTabs';
import { ErrorBanner, ProgressBar, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { dateLabel, formatNumber, shortDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import type { Resource } from '../../lib/hooks';
import { estimateMaintenance, maintenanceProgressPercent, maintenanceProgressText, suggestionText } from '../../lib/maintenance';
import type { MaintenanceEstimate } from '../../lib/maintenance';
import { calorieGraph, calorieHeadline, caloriePoints, inRange, joined, weightAim, weightGraph, weightHeadline, weightPoints, weightWords } from '../../lib/nutritionGraph';
import type { BodyRange, DayPoint } from '../../lib/nutritionGraph';
import { FOOD } from '../../lib/nutritionView';
import { usePreferences } from '../../lib/preferences';
import { useTheme, useTint } from '../../lib/theme';
import { quietLook, quietOn } from '../../lib/tint';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';
import type { WeightGoal } from '../../lib/weightGoal';
import { useAllTime } from './useTrend';
import type { Trend } from './useTrend';
import { useAllWeights } from './useWeights';
import { WeightGoalSheet } from './WeightGoalSheet';

const TABS = [
  { value: 'calories', label: 'Calories' },
  { value: 'weight', label: 'Weight' },
] as const;
const RANGES: ReadonlyArray<{ value: BodyRange; label: string; spoken: string }> = [
  { value: '30d', label: '30D', spoken: '30 days' },
  { value: '90d', label: '90D', spoken: '90 days' },
  { value: 'all', label: 'All', spoken: 'All time' },
];
/** A card without a graph holds only its headline. */
const BARE = 108;

const NO_WEIGHTS: WeightPoint[] = [];

export const Trends = memo(function Trends({
  today,
  trend,
  weights,
  target,
  goalCalories,
  weightGoal,
  onWeightGoal,
  onTargetSaved,
}: {
  today: string;
  trend: Resource<Trend>;
  weights: Resource<WeightPoint[]>;
  /** The day's targets; undefined while they are not loaded. */
  target: NutritionTarget | undefined;
  goalCalories: number;
  /** Undefined while loading, null when unset. */
  weightGoal: WeightGoal | null | undefined;
  onWeightGoal: (goal: WeightGoal | null) => void;
  onTargetSaved: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('calories');
  const series = weights.data ?? NO_WEIGHTS;
  const days = trend.data?.nutritionTrend;
  const estimate = useMemo(
    () => (days ? estimateMaintenance({ intake: days, weights: series, goal: weightGoal ?? null, asOfDateKey: today, excludeIntakeDateKey: today }) : null),
    [days, series, weightGoal, today],
  );
  return (
    <View>
      <TextTabs label="Graph" size={22} options={TABS} value={tab} onChange={setTab} />
      <View style={styles.cards}>
        {tab === 'calories' ? (
          <>
            <Calories today={today} trend={trend} goal={goalCalories} burn={estimate?.status === 'ready' ? estimate.maintenanceKcal : null} />
            {estimate ? <Burn estimate={estimate} target={target} onSaved={onTargetSaved} /> : null}
          </>
        ) : (
          <Weight today={today} weights={weights} goal={weightGoal} onGoal={onWeightGoal} />
        )}
      </View>
    </View>
  );
});

/** The point under the finger, forgotten as soon as other points are drawn. */
function useSelection(points: readonly DayPoint[]) {
  const [selection, setSelection] = useState<{ points: readonly DayPoint[]; index: number | null }>({ points, index: null });
  const selected = selection.points === points ? selection.index : null;
  const onSelect = useCallback(
    (index: number | null) => {
      if (index !== null && selected === null) haptics.tap();
      setSelection({ points, index });
    },
    [points, selected],
  );
  return { selected, onSelect };
}

/** A day on the axis, short enough for its line. */
function axisDate(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, -1)) return 'Yesterday';
  return dateKey.slice(0, 4) === today.slice(0, 4) || dateKey > addDays(today, -300) ? shortDate(dateKey) : `${shortDate(dateKey).split(' ')[0]} ${dateKey.slice(0, 4)}`;
}

function Calories({ today, trend, goal, burn }: { today: string; trend: Resource<Trend>; goal: number; burn: number | null }) {
  const { colors } = useTheme();
  const tint = useTint(FOOD);
  const width = useCardWidth();
  const [range, setRange] = useState<BodyRange>('30d');
  const all = useAllTime(range === 'all', today);
  const recent = trend.data?.nutritionTrend;
  const older = range === 'all' ? all.data?.nutritionTrend : null;
  // Until everything has arrived, the last 90 days stay.
  const shown = range === 'all' && !older ? '90d' : range;
  const points = useMemo(() => caloriePoints(joined(recent ?? [], older), today), [recent, older, today]);
  const drawn = useMemo(() => calorieGraph(inRange(points, shown), { goal, burn, width }), [points, shown, goal, burn, width]);
  const list = drawn?.points ?? points;
  const { selected, onSelect } = useSelection(list);
  const dated = (dateKey: string) => dateLabel(dateKey, today);
  // A finger reads its own day; the week at rest is counted from every day there is.
  const { figure, unit, beside } = calorieHeadline(selected === null ? points : list, selected, goal, today, dated);
  return (
    <>
      <ErrorBanner message={trend.error ?? all.error} onRetry={trend.error ? trend.reload : all.reload} />
      <GraphCard
        label="Calories graph"
        stage={tint.stage}
        tone={tint.tone}
        figure={figure}
        unit={unit}
        beside={recent ? beside : ' '}
        height={drawn ? undefined : BARE}
        ranges={drawn ? <RangeRow options={RANGES} value={range} onChange={setRange} color={tint.tone} quiet={quietOn(tint.stage, colors)} /> : undefined}
      >
        {drawn ? (
          <LineGraph
            graph={drawn.graph}
            values={drawn.values}
            selected={selected}
            onSelect={onSelect}
            spoken={`Calories a day, ${RANGES.find((option) => option.value === shown)?.spoken}. ${figure} ${unit}, ${beside}. Your goal is ${formatNumber(goal)}${burn === null ? '' : `, and you burn about ${formatNumber(burn)}`}.`}
            tone={tint.tone}
            stage={tint.stage}
            level={formatNumber}
            date={(index) => axisDate(list[index].dateKey, today)}
            target={{ label: drawn.together && burn !== null ? `Your goal, you burn ${formatNumber(burn)}` : 'Your goal', number: formatNumber(goal) }}
            second={burn === null ? undefined : { label: 'What you burn', number: formatNumber(burn) }}
          />
        ) : null}
      </GraphCard>
    </>
  );
}

/** What you burn, from food and weight of the last weeks, and a goal to go with it. */
function Burn({ estimate, target, onSaved }: { estimate: MaintenanceEstimate; target: NutritionTarget | undefined; onSaved: () => void }) {
  const { colors } = useTheme();
  const tint = useTint(FOOD);
  const unit = usePreferences().preferences.weightUnit;
  const [saving, setSaving] = useState(false);

  if (estimate.status === 'insufficient') {
    return (
      <Foot>
        <View style={styles.words}>
          <T maxFontSizeMultiplier={1.3} style={styles.title}>What you burn</T>
          <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>{`Not enough data yet, ${maintenanceProgressText(estimate)}`}</T>
          <View style={styles.progress}>
            <ProgressBar height={4} color={tint.tone} percent={maintenanceProgressPercent(estimate)} />
          </View>
        </View>
      </Foot>
    );
  }

  const suggested = estimate.suggestedTargetKcal;
  const set = target?.calories === suggested;
  const use = async () => {
    if (!target || saving) return;
    setSaving(true);
    try {
      await api.nutrition.saveTarget({ ...target, calories: suggested });
      haptics.success();
      toast(`Goal set to ${formatNumber(suggested)} kcal`);
      onSaved();
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
    } finally {
      setSaving(false);
    }
  };
  const quiet = quietLook(colors);
  return (
    <Foot>
      <View style={styles.words}>
        <T maxFontSizeMultiplier={1.3} style={styles.title}>{`You burn about ${formatNumber(estimate.maintenanceKcal)} a day`}</T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>
          {`${set ? 'Your goal matches your pace' : suggestionText(estimate, unit)} · ±${formatNumber(estimate.uncertaintyKcal)}`}
        </T>
      </View>
      {target ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={set ? 'Goal set' : `Use ${formatNumber(suggested)} calories as your goal`}
          accessibilityState={{ disabled: set || saving, busy: saving }}
          disabled={set || saving}
          onPress={() => void use()}
          style={({ pressed }) => [styles.use, { backgroundColor: set ? quiet.fill : tint.tone, opacity: pressed || saving ? 0.6 : 1 }]}
        >
          <T maxFontSizeMultiplier={1.2} color={set ? colors.ink2 : tint.onTone} style={styles.useName}>
            {set ? 'Goal set' : `Use ${formatNumber(suggested)}`}
          </T>
        </Pressable>
      ) : null}
    </Foot>
  );
}

function Weight({ today, weights, goal, onGoal }: { today: string; weights: Resource<WeightPoint[]>; goal: WeightGoal | null | undefined; onGoal: (goal: WeightGoal | null) => void }) {
  const { colors } = useTheme();
  const tint = useTint();
  const width = useCardWidth();
  const unit = usePreferences().preferences.weightUnit;
  const [range, setRange] = useState<BodyRange>('30d');
  const [editing, setEditing] = useState(false);
  const all = useAllWeights(range === 'all');
  const recent = weights.data;
  const older = range === 'all' ? all.data : null;
  const shown = range === 'all' && !older ? '90d' : range;
  const points = useMemo(() => weightPoints(joined(recent ?? NO_WEIGHTS, older)), [recent, older]);
  const dated = useCallback((dateKey: string) => dateLabel(dateKey, today), [today]);
  const aim = useMemo(() => (goal ? weightAim(points, goal, today, unit, dated) : null), [points, goal, today, unit, dated]);
  const forecast = aim?.forecast ?? null;
  const targetKg = goal?.targetWeightKg ?? null;
  const drawn = useMemo(
    () => weightGraph(inRange(points, shown), { targetKg, forecastDays: forecast?.days ?? null, unit, width }),
    [points, shown, targetKg, forecast, unit, width],
  );
  const list = drawn?.points ?? points;
  const { selected, onSelect } = useSelection(list);
  const { figure, unit: words, beside } = weightHeadline(selected === null ? points : list, selected, unit, dated);
  return (
    <>
      <ErrorBanner message={weights.error ?? all.error} onRetry={weights.error ? weights.reload : all.reload} />
      <GraphCard
        label="Weight graph"
        stage={tint.stage}
        tone={tint.tone}
        figure={figure}
        unit={words}
        beside={recent ? beside : ' '}
        height={drawn ? undefined : BARE}
        ranges={drawn ? <RangeRow options={RANGES} value={range} onChange={setRange} color={tint.tone} quiet={quietOn(tint.stage, colors)} /> : undefined}
      >
        {drawn ? (
          <LineGraph
            graph={drawn.graph}
            values={drawn.values}
            selected={selected}
            onSelect={onSelect}
            spoken={`Weight, ${RANGES.find((option) => option.value === shown)?.spoken}. ${figure} ${words}, ${beside}.${aim && targetKg !== null ? ` Your target is ${weightWords(targetKg, unit)} ${unit}, ${aim.sentence}.` : ''}`}
            tone={tint.tone}
            stage={tint.stage}
            level={formatLevel}
            date={(index) => axisDate(list[index].dateKey, today)}
            target={aim && targetKg !== null ? { label: aim.sentence, number: weightWords(targetKg, unit) } : undefined}
            endDate={forecast ? axisDate(forecast.dateKey, today) : undefined}
          />
        ) : null}
      </GraphCard>
      {goal === undefined ? null : (
        <Foot>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={goal ? `Target ${weightWords(goal.targetWeightKg, unit)} ${unit}. Edit` : 'Set a target weight'}
            onPress={() => setEditing(true)}
            style={({ pressed }) => [styles.aim, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={styles.aimName}>
              <T maxFontSizeMultiplier={1.3} color={tint.tone} style={styles.useName}>
                {goal ? `Target ${weightWords(goal.targetWeightKg, unit)} ${unit}` : 'Set a target weight'}
              </T>
              <MaterialSymbol name="edit" color={tint.tone} size={18} />
            </View>
            {aim?.progress ? (
              <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={[styles.sub, styles.center]}>
                {aim.progress}
              </T>
            ) : null}
          </Pressable>
        </Foot>
      )}
      {editing ? (
        <WeightGoalSheet
          goal={goal ?? null}
          currentKg={points.at(-1)?.value ?? null}
          unit={unit}
          onSave={onGoal}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}

const formatLevel = (value: number) => String(Math.round(value * 10) / 10);

/** The tile that ends a graph's card. */
function Foot({ children }: { children: ReactNode }) {
  const { surfaces } = useTheme();
  return <View style={[styles.foot, { backgroundColor: surfaces.card }]}>{children}</View>;
}

const styles = StyleSheet.create({
  cards: { paddingTop: SPACE.sm },
  foot: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingLeft: 18,
    paddingRight: SPACE.md,
    paddingVertical: SPACE.md,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
  center: { textAlign: 'center' },
  progress: { paddingTop: SPACE.sm },
  use: { minHeight: 52, paddingHorizontal: 18, borderRadius: RADIUS.add, alignItems: 'center', justifyContent: 'center' },
  useName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  aim: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  aimName: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
