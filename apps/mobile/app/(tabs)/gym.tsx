import { displayWeight } from '@progress-graph/core';
import type { MuscleDistributionPoint, PreviousExerciseSets, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ChevronRight, History, Plus } from 'lucide-react-native';
import { memo, useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { BarChart } from '../../src/components/charts';
import { EquipmentIcon } from '../../src/components/EquipmentIcon';
import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  ListRow,
  Loading,
  PillRow,
  ProgressBar,
  Row,
  Section,
  Segmented,
  Sheet,
  T,
} from '../../src/components/ui';
import { Progression } from '../../src/features/gym/Progression';
import { MUSCLE_LABEL, compactTick, volumeText } from '../../src/features/gym/shared';
import { VariationCompare } from '../../src/features/gym/VariationCompare';
import { WorkoutLogger } from '../../src/features/gym/WorkoutLogger';
import { WorkoutScheduleCard } from '../../src/features/gym/WorkoutScheduleCard';
import { WorkoutSheet } from '../../src/features/gym/WorkoutSheet';
import { ApiError, api } from '../../src/lib/api';
import type { GymRange, ServerWorkout } from '../../src/lib/api';
import { longDate, shortDate } from '../../src/lib/format';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

const NO_PREVIOUS: Record<string, PreviousExerciseSets> = {};

const RANGES = [
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
] as const;

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T variant="heading" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T variant="caption">{label}</T>
    </View>
  );
}

function Distribution({ rows, unit }: { rows: MuscleDistributionPoint[]; unit: WeightUnit }) {
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: 14, paddingBottom: 20 }}>
      {rows.map((row) => (
        <View key={row.muscleGroup} style={{ gap: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="strong">{MUSCLE_LABEL[row.muscleGroup]}</T>
            <T variant="label">
              {`${Math.round(row.percent)}% · ${row.sets} ${row.sets === 1 ? 'set' : 'sets'} · ${volumeText(row.volumeKg, unit)} ${unit}`}
            </T>
          </Row>
          <ProgressBar percent={row.percent} height={6} />
        </View>
      ))}
    </View>
  );
}

const WorkoutRow = memo(function WorkoutRow({
  workout,
  unit,
  onOpen,
}: {
  workout: ServerWorkout;
  unit: WeightUnit;
  onOpen: (workout: ServerWorkout) => void;
}) {
  const { colors } = useTheme();
  const names = [...new Set(workout.sets.map((set) => set.exerciseName))];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${workout.title}, ${longDate(workout.dateKey)}`}
        onPress={() => onOpen(workout)}
        android_ripple={{ color: colors.hairline }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: GUTTER, paddingVertical: 14 }}
      >
        <EquipmentIcon equipment={workout.sets[0]?.equipment ?? 'barbell'} size={28} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1}>
            {workout.title}
          </T>
          <T variant="caption">
            {`${longDate(workout.dateKey)} · ${workout.workingSetsCount} sets · ${volumeText(workout.totalVolumeKg, unit)} ${unit}`}
          </T>
          {names.length > 0 ? (
            <T variant="caption" numberOfLines={1}>
              {names.join(', ')}
            </T>
          ) : null}
        </View>
        <ChevronRight size={18} color={colors.ink3} />
      </Pressable>
      <Divider inset={GUTTER} />
    </>
  );
});

/** The recent workouts list, or one workout opened from it. Never two sheets at once. */
type RecentSheet = { kind: 'closed' } | { kind: 'list' } | { kind: 'workout'; workout: ServerWorkout };

function recentDetail(recent: readonly ServerWorkout[] | undefined, failed: boolean): string {
  if (!recent) return failed ? 'Couldn’t load' : 'Loading…';
  const [latest] = recent;
  if (!latest) return 'No workouts yet';
  return `Last: ${latest.title.trim() || 'Workout'} · ${longDate(latest.dateKey)}`;
}

function RecentWorkoutsSheet({
  recent,
  unit,
  onOpen,
  onLog,
  onClose,
}: {
  recent: readonly ServerWorkout[] | undefined;
  unit: WeightUnit;
  onOpen: (workout: ServerWorkout) => void;
  onLog: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible full title="Recent workouts" onClose={onClose}>
      {!recent ? (
        <Loading />
      ) : recent.length === 0 ? (
        <EmptyState text="No workouts yet." action={<Button small label="Log your first" onPress={onLog} />} />
      ) : (
        <View style={{ marginHorizontal: -GUTTER, marginTop: -GUTTER }}>
          {recent.map((workout) => (
            <WorkoutRow key={workout.id} workout={workout} unit={unit} onOpen={onOpen} />
          ))}
        </View>
      )}
    </Sheet>
  );
}

export default function GymTab() {
  const { preferences } = usePreferences();
  // Reachable by a deep link even while switched off.
  return preferences.gymEnabled ? <Gym /> : <Redirect href="/" />;
}

function Gym() {
  const today = useToday();
  const { colors } = useTheme();
  const { preferences, updatePreferences } = usePreferences();
  const unit = preferences.weightUnit;
  const [range, setRange] = useState<GymRange>('90d');
  /** Open while logging a workout outside today's plan, or another day's. */
  const [logging, setLogging] = useState(false);
  const [recentSheet, setRecentSheet] = useState<RecentSheet>({ kind: 'closed' });
  const [weekIndex, setWeekIndex] = useState<number | null>(null);
  // Stable, so a scrub never redraws the memoized bars.
  const volumeBar = useCallback(() => colors.ink, [colors]);
  const [version, setVersion] = useState(0);
  /** Set by tapping the live workout notification. */
  const { workout: resume } = useLocalSearchParams<{ workout?: string }>();

  useEffect(() => {
    if (resume !== 'resume') return;
    setLogging(true);
    router.setParams({ workout: undefined });
  }, [resume]);

  // Changing range keeps the last figures up until the new ones load, so nothing blinks.
  const analytics = useResource(`gym:${today}:${range}`, () => api.gym.analytics({ dateKey: today, range }), {
    keepPrevious: true,
  });
  const workouts = useResource('gym-workouts', () => api.gym.workouts({ limit: 20 }));
  // Null from servers that predate variations, which hides everything built on them.
  const variationList = useResource('gym-variations', () =>
    api.gym.variations().then(
      (result) => result.variations,
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      },
    ),
  );
  const data = analytics.data;
  const recent = workouts.data?.workouts;
  const variations = variationList.data ?? undefined;
  const { reload: reloadVariations, mutate: mutateVariations } = variationList;
  const { mutate: mutateWorkouts } = workouts;

  const { reload: reloadAnalytics } = analytics;
  const { reload: reloadWorkouts } = workouts;
  const changed = useCallback(() => {
    reloadAnalytics();
    reloadWorkouts();
    setVersion((value) => value + 1);
  }, [reloadAnalytics, reloadWorkouts]);
  const variationsChanged = useCallback(() => {
    reloadVariations();
    setVersion((value) => value + 1);
  }, [reloadVariations]);
  const variationSaved = useCallback(
    (variation: WorkoutVariation) =>
      mutateVariations((current) => current && [...current.filter((v) => v.id !== variation.id), variation]),
    [mutateVariations],
  );
  /** Shows a queued save at once; null takes it back out. */
  const workoutSaved = useCallback(
    (id: string, workout: ServerWorkout | null) =>
      mutateWorkouts((current) => {
        const others = current.workouts.filter((saved) => saved.id !== id);
        return { ...current, workouts: workout ? [workout, ...others] : others };
      }),
    [mutateWorkouts],
  );

  const weeks = data?.weeklyVolume ?? [];
  const week = weekIndex === null ? weeks.at(-1) : weeks[weekIndex];
  const summary = data?.summary;

  return (
    <>
      <Screen
        title="Gym"
        refreshing={analytics.refreshing}
        onRefresh={() => {
          analytics.refresh();
          workouts.reload();
          variationList.reload();
          setVersion((value) => value + 1);
        }}
      >
        <WorkoutScheduleCard
          today={today}
          unit={unit}
          variations={variations}
          workouts={recent}
          previousByExercise={data?.previousByExercise ?? NO_PREVIOUS}
          paused={logging}
          onWorkoutSaved={workoutSaved}
          onVariationSaved={variationSaved}
          onVariationsChanged={variationsChanged}
        />
        <Row style={{ gap: 12, paddingHorizontal: GUTTER, paddingTop: 16 }}>
          <View style={{ width: 116 }}>
            <Segmented options={UNITS} value={unit} onChange={(weightUnit) => updatePreferences({ weightUnit })} />
          </View>
          <Button style={{ flex: 1 }} icon={Plus} label="Log Workout" onPress={() => setLogging(true)} />
        </Row>
        <ListRow
          icon={History}
          title="Recent workouts"
          detail={recentDetail(recent, Boolean(workouts.error))}
          onPress={() => setRecentSheet({ kind: 'list' })}
        />

        <Row style={{ gap: 12, paddingHorizontal: GUTTER, paddingVertical: 18 }}>
          <Kpi label="Workouts" value={summary ? String(summary.totalWorkouts) : '—'} />
          <Kpi label="This week" value={summary ? String(summary.thisWeekWorkouts) : '—'} />
          <Kpi label="Streak weeks" value={summary ? String(summary.streakWeeks) : '—'} />
          <Kpi label={`Volume (${unit})`} value={summary ? volumeText(summary.totalVolumeKg, unit) : '—'} />
        </Row>
        <ErrorBanner message={analytics.error ?? workouts.error} onRetry={changed} />

        <Divider />
        {!data ? (
          analytics.error ? null : (
            <Loading />
          )
        ) : (
          <>
            <Section title="Strength progression">
              <PillRow options={RANGES} value={range} onChange={setRange} />
              <Progression
                today={today}
                range={range}
                unit={unit}
                exercises={data.loggedExercises}
                variations={variations ?? []}
                version={version}
              />
              <View style={{ height: 16 }} />
            </Section>

            {variations ? <VariationCompare today={today} unit={unit} variations={variations} version={version} /> : null}

            <Divider />
            <Section title="Weekly volume">
              <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 20 }}>
                {!week || weeks.every((w) => w.totalSets === 0) ? (
                  <EmptyState text="No volume in the last 12 weeks." />
                ) : (
                  <>
                    <T variant="label">
                      {`Week of ${shortDate(week.weekStartDateKey)} · ${volumeText(week.totalVolumeKg, unit)} ${unit} · ${week.sessionCount} ${week.sessionCount === 1 ? 'workout' : 'workouts'}`}
                    </T>
                    <BarChart
                      height={170}
                      values={weeks.map((w) => displayWeight(w.totalVolumeKg, unit))}
                      labels={weeks.map((w) => shortDate(w.weekStartDateKey))}
                      barColor={volumeBar}
                      formatTick={compactTick}
                      selected={weekIndex}
                      onSelect={setWeekIndex}
                      accessibilityLabel={`Weekly training volume for ${weeks.length} weeks`}
                    />
                  </>
                )}
              </View>
            </Section>

            <Divider />
            <Section
              title="Muscle groups"
              action={<T variant="label">{range === 'all' ? 'All time' : `Last ${parseInt(range, 10)} days`}</T>}
            >
              {data.muscleDistribution.length === 0 ? (
                <EmptyState text="No working sets in this range." />
              ) : (
                <Distribution rows={data.muscleDistribution} unit={unit} />
              )}
            </Section>
          </>
        )}
      </Screen>

      {logging ? (
        <WorkoutLogger
          today={today}
          unit={unit}
          previousByExercise={data?.previousByExercise ?? NO_PREVIOUS}
          workouts={recent ?? []}
          onClose={() => setLogging(false)}
          onSaved={(workout) => workoutSaved(workout.id, workout)}
        />
      ) : null}
      {recentSheet.kind === 'list' ? (
        <RecentWorkoutsSheet
          recent={recent}
          unit={unit}
          onOpen={(workout) => setRecentSheet({ kind: 'workout', workout })}
          onLog={() => {
            setRecentSheet({ kind: 'closed' });
            setLogging(true);
          }}
          onClose={() => setRecentSheet({ kind: 'closed' })}
        />
      ) : recentSheet.kind === 'workout' ? (
        <WorkoutSheet
          workout={recentSheet.workout}
          unit={unit}
          onClose={() => setRecentSheet({ kind: 'list' })}
          onChanged={changed}
        />
      ) : null}
    </>
  );
}
