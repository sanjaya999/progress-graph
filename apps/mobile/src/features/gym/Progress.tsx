/** Strength and volume in one card: two words choose which. */
import type { WeeklyVolumePoint, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { displayWeight } from '@progress-graph/core';
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BarGraph } from '../../components/graph/BarGraph';
import { GhostButton, GraphCard, RangeRow, useCardWidth } from '../../components/graph/GraphCard';
import { LineGraph } from '../../components/graph/LineGraph';
import { TextTabs } from '../../components/TextTabs';
import { ErrorBanner, Loading, T } from '../../components/ui';
import { api } from '../../lib/api';
import type { GymAnalytics, ServerWorkout } from '../../lib/api';
import { formatNumber, shortDate } from '../../lib/format';
import { buildBarGraph, cardBox } from '../../lib/graph';
import { splitOf } from '../../lib/gymView';
import { haptics } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { half, inReps, liftsOf, repsAtTop, strengthGraph, weekBefore } from '../../lib/strength';
import type { StrengthRange } from '../../lib/strength';
import { useTheme, useTint } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';
import { compactTick, volumeText, weightNumber, weightText } from './shared';
import { Tile, Tiles } from './Tiles';
import { splitKey } from './variations';

const PAGES = [
  { value: 'strength', label: 'Strength' },
  { value: 'volume', label: 'Volume' },
] as const;
const RANGES: ReadonlyArray<{ value: StrengthRange; label: string; spoken: string }> = [
  { value: '30d', label: '30D', spoken: '30 days' },
  { value: '90d', label: '90D', spoken: '90 days' },
  { value: 'all', label: 'All', spoken: 'All time' },
];
const IN_RANGE: Record<StrengthRange, string> = { '30d': 'in 30 days', '90d': 'in 90 days', all: 'all time' };

interface ProgressProps {
  today: string;
  unit: WeightUnit;
  exercises: GymAnalytics['loggedExercises'];
  workouts: readonly ServerWorkout[];
  variations: readonly WorkoutVariation[];
  /** The colors of the week's splits, by `splitKey`. */
  colorOf: ReadonlyMap<string, string>;
  /** The last twelve weeks, oldest first. */
  weeks: readonly WeeklyVolumePoint[];
  /** What the week that runs should come to, in kilograms. */
  forecast: number | null;
  summary: GymAnalytics['summary'];
  /** Changes after a workout is edited, to load again. */
  version: number;
}

export const Progress = memo(function Progress(props: ProgressProps) {
  const [page, setPage] = useState<'strength' | 'volume'>('strength');
  return (
    <>
      <View style={styles.pages}>
        <TextTabs size={22} label="Strength or volume" options={PAGES} value={page} onChange={setPage} />
      </View>
      {page === 'strength' ? <Strength {...props} /> : <Volume {...props} />}
    </>
  );
});

const number = (value: number) => String(half(value));
const more = (value: number) => `${value < 0 ? '−' : '+'}${number(Math.abs(value))}`;

function Strength({ today, unit, exercises, workouts, variations, colorOf, version }: ProgressProps) {
  const width = useCardWidth();
  const [chosen, setChosen] = useState<string>();
  const [range, setRange] = useState<StrengthRange>('90d');
  const [ghostOn, setGhostOn] = useState(false);
  const exercise = exercises.find((one) => one.exerciseId === chosen) ?? exercises[0];
  const exerciseId = exercise?.exerciseId;

  // An exercise wears the color of the split that trains it.
  const color = useMemo(() => {
    const planned = variations.find((variation) => colorOf.has(splitKey(variation.split)) && variation.exercises.some((one) => one.exerciseId === exerciseId));
    const trained = planned ? undefined : workouts.find((workout) => workout.sets.some((set) => set.exerciseId === exerciseId));
    const split = planned?.split ?? (trained && splitOf(trained, variations));
    return split === undefined ? undefined : colorOf.get(splitKey(split));
  }, [variations, workouts, colorOf, exerciseId]);
  const tint = useTint(color);

  // All of it at once: every range, and the period before each, is a part of the same entries.
  const resource = useResource(`gym-progress:${today}:all:${exerciseId}`, async () =>
    exerciseId ? (await api.gym.analytics({ dateKey: today, range: 'all', exerciseId })).exerciseProgress : null,
  );
  const { reload } = resource;
  useEffect(() => {
    if (version > 0) void reload();
  }, [version, reload]);

  const points = resource.data?.points;
  const lifts = useMemo(() => (points && exerciseId ? liftsOf(points, workouts, today, exerciseId) : null), [points, workouts, today, exerciseId]);
  const view = useMemo(() => (lifts ? strengthGraph({ lifts, range, today, unit, haunted: ghostOn, width }) : null), [lifts, range, today, unit, ghostOn, width]);

  // Kept with what it belongs to, so a new graph never shows an old entry.
  const [selection, setSelection] = useState<{ of: unknown; index: number | null }>({ of: null, index: null });
  const selected = view && selection.of === view.graph ? selection.index : null;
  const select = (index: number | null) => {
    if (index !== null && selected === null) haptics.tap();
    setSelection({ of: view?.graph, index });
  };

  if (!exercise) {
    return (
      <View style={styles.gap}>
        <GraphCard label="Strength graph" stage={tint.stage} tone={tint.tone} figure="—" unit={unit} beside="1 rep max">
          <Empty>Log a workout to see your strength grow.</Empty>
        </GraphCard>
      </View>
    );
  }

  const reps = lifts !== null && inReps(lifts);
  const name = reps ? 'reps' : unit;
  const liftText = (point: NonNullable<typeof lifts>[number]) => {
    const own = repsAtTop(point);
    return reps ? `${point.bestReps} reps` : own === null ? weightText(point.topWeightKg, unit) : `${weightNumber(point.topWeightKg, unit)} × ${own}`;
  };
  const last = view ? view.values.length - 1 : 0;
  const at = selected === null ? last : Math.min(selected, last);
  const picked = at < last;
  const entry = view?.entries[at];
  const before = lifts ? weekBefore(lifts, today) : null;
  const valueOf = (point: NonNullable<typeof lifts>[number]) => (reps ? point.bestReps : displayWeight(point.estimated1RMKg, unit));

  let figure = '—';
  let beside = '';
  let unitWords = reps ? 'reps, best set' : `${unit}, 1 rep max`;
  if (view && entry) {
    const mine = half(view.values[at]);
    const theirs = view.ghost?.[at] ?? null;
    const ahead = theirs === null ? 0 : mine - half(theirs);
    const since = before ? mine - half(valueOf(before.point)) : 0;
    const then = before && (before.lastWeek ? 'last week' : shortDate(before.point.dateKey));
    figure = number(theirs === null ? mine : Math.abs(ahead));
    beside =
      theirs !== null
        ? ahead > 0 ? 'ahead of your ghost' : ahead < 0 ? 'behind your ghost' : 'level with your ghost'
        : picked || !before
          ? `from ${liftText(entry)}`
          : since === 0 ? `same as ${before.lastWeek ? '' : 'on '}${then}` : width < NARROW && before.lastWeek ? `${more(since)} in a week` : `${more(since)} since ${then}`;
    if (picked) unitWords = [name, shortDate(entry.dateKey), variations.find((variation) => variation.id === entry.variationId)?.name].filter(Boolean).join(', ');
  }
  const when = view?.forecast ? shortDate(view.forecast.dateKey) : undefined;
  const sentence = view ? `${number(view.away)} ${name} ${width < NARROW ? 'to' : 'more to reach'} ${view.target}${when ? `, around ${when}` : ''}` : '';

  const shownDays = view?.entries ?? [];
  const records = resource.data?.personalRecords;
  const best = (pick: (point: NonNullable<typeof lifts>[number]) => number, known = 0) => Math.max(known, ...(lifts ?? []).map(pick));
  return (
    <>
      <View style={styles.machines}>
        <TextTabs label="Machine" options={exercises.map((one) => ({ value: one.exerciseId, label: one.exerciseName }))} value={exercise.exerciseId} onChange={setChosen} color={tint.tone} />
      </View>
      <ErrorBanner message={resource.error} onRetry={reload} />
      <GraphCard
        label="Strength graph"
        stage={tint.stage}
        tone={tint.tone}
        figure={figure}
        unit={unitWords}
        beside={beside}
        ranges={<RangeRow options={RANGES} value={range} onChange={setRange} color={tint.tone} />}
        action={<GhostButton on={ghostOn && view?.ghostReady === true} ready={view?.ghostReady === true} onPress={() => setGhostOn((on) => !on)} />}
      >
        {view ? (
          <LineGraph
            graph={view.graph}
            values={view.values}
            ghost={view.ghost}
            selected={selected}
            onSelect={select}
            spoken={`${exercise.exerciseName}, ${reps ? 'best set' : 'estimated 1 rep max'} ${figure} ${unitWords}. ${beside}. ${sentence}`}
            tone={tint.tone}
            stage={tint.stage}
            level={(value) => formatNumber(value)}
            date={(index) => (view.entries[index] ? shortDate(view.entries[index].dateKey) : null)}
            target={{ label: sentence, number: String(view.target) }}
            endDate={when}
          />
        ) : !lifts ? (
          resource.error ? null : (
            <View style={styles.empty}>
              <Loading />
            </View>
          )
        ) : (
          <Empty>{`Nothing ${IN_RANGE[range]}`}</Empty>
        )}
      </GraphCard>
      <Tiles>
        <Tile
          name={!before || before.lastWeek ? 'Last week' : shortDate(before.point.dateKey)}
          value={before ? liftText(before.point) : '—'}
          sub={before ? (reps ? `${before.point.setCount} sets` : `${number(valueOf(before.point))} ${unit}`) : 'nothing yet'}
          color={tint.tone}
        />
        {reps ? (
          <Tile name="Most reps" value={String(best((point) => point.bestReps))} sub="in one set" color={tint.tone} />
        ) : (
          <Tile name="Heaviest" value={lifts ? weightText(best((point) => point.topWeightKg, records?.maxWeightKg), unit) : '—'} sub="on the bar" color={tint.tone} />
        )}
        {reps ? (
          <Tile name="Days" value={String(shownDays.length)} sub={IN_RANGE[range]} color={tint.tone} />
        ) : (
          <Tile name="Best session" value={lifts ? `${volumeText(best((point) => point.totalVolumeKg, records?.maxSessionVolumeKg), unit)} ${unit}` : '—'} sub="lifted" color={tint.tone} />
        )}
        <Tile name="Sets" value={lifts ? String(shownDays.reduce((sum, point) => sum + point.setCount, 0)) : '—'} sub={IN_RANGE[range]} color={tint.tone} />
      </Tiles>
    </>
  );
}

/** On a narrower card the long sentences run into the numbers. */
const NARROW = 340;

const VOLUME_HEIGHT = 372;
const VOLUME_BAND = { top: 124, bottom: 328 };
const VOLUME_STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000];

function Volume({ unit, weeks, forecast, summary }: ProgressProps) {
  const tint = useTint();
  const width = useCardWidth();
  const last = weeks.length - 1;
  const values = useMemo(() => weeks.map((week) => displayWeight(week.totalVolumeKg, unit)), [weeks, unit]);
  const lastWeek = weeks[last - 1];
  const toBeat = lastWeek?.totalVolumeKg ? values[last - 1] : null;
  const graph = useMemo(
    () =>
      values.length && values.some((value) => value > 0)
        ? buildBarGraph({ box: cardBox(width, VOLUME_BAND), values, target: toBeat, forecast: forecast === null ? null : displayWeight(forecast, unit), steps: VOLUME_STEPS })
        : null,
    [values, width, toBeat, forecast, unit],
  );
  const [selected, setSelected] = useState<number | null>(null);
  const select = (index: number | null) => {
    if (index !== null) haptics.select();
    setSelected(index);
  };
  const at = selected === null ? last : Math.min(selected, last);
  const week = weeks[at];
  const picked = at < last;
  const workoutsIn = (count: number) => `${count} ${count === 1 ? 'workout' : 'workouts'}`;
  const missing = toBeat === null ? 0 : toBeat - values[last];
  const sentence = toBeat === null ? undefined : missing > 0 ? `${formatNumber(missing)} ${unit} more to beat last week` : `You beat last week by ${formatNumber(-missing)} ${unit}`;
  const figure = formatNumber(values[at] ?? 0);
  const beside = picked ? `week of ${shortDate(week.weekStartDateKey)}` : width < NARROW ? 'this week' : 'this week so far';
  return (
    <View style={styles.gap}>
      <GraphCard label="Volume graph" stage={tint.stage} tone={tint.tone} figure={figure} unit={picked ? `${unit}, ${workoutsIn(week.sessionCount)}` : unit} beside={beside} height={VOLUME_HEIGHT}>
        {graph ? (
          <BarGraph
            graph={graph}
            selected={selected}
            onSelect={select}
            spoken={`Weekly volume. ${figure} ${unit} ${beside}. ${sentence ?? ''}`}
            tone={tint.tone}
            level={compactTick}
            date={(index) => (index === last ? 'This week' : shortDate(weeks[index].weekStartDateKey))}
            sentence={sentence}
          />
        ) : (
          <Empty>Nothing lifted in the last 12 weeks.</Empty>
        )}
      </GraphCard>
      <Tiles>
        <Tile name="Last week" value={`${volumeText(lastWeek?.totalVolumeKg ?? 0, unit)} ${unit}`} sub={workoutsIn(lastWeek?.sessionCount ?? 0)} color={tint.tone} />
        <Tile name="In a row" value={`${summary.streakWeeks} ${summary.streakWeeks === 1 ? 'week' : 'weeks'}`} sub={`${workoutsIn(weeks[last]?.sessionCount ?? 0)} this week`} color={tint.tone} />
        <Tile name="In all" value={`${volumeText(summary.totalVolumeKg, unit)} ${unit}`} sub={`in ${workoutsIn(summary.totalWorkouts)}`} color={tint.tone} />
      </Tiles>
    </View>
  );
}

function Empty({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <T color={colors.ink2} style={styles.emptyText}>
        {children}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  pages: { paddingTop: SPACE.xxl },
  machines: { paddingVertical: SPACE.xs },
  gap: { paddingTop: SPACE.sm },
  empty: { position: 'absolute', left: SPACE.xxl, right: SPACE.xxl, top: 140, height: 200, alignItems: 'center', justifyContent: 'center' },
  emptyText: { textAlign: 'center', fontSize: 15, lineHeight: 21 },
});
