/** Gym: today's split and its machines, the workouts, and how muscles, strength and volume come along. */
import type { PreviousExerciseSets, WorkoutVariation } from '@progress-graph/core';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge } from '../../src/components/Badge';
import { useBarSpace } from '../../src/components/BottomBar';
import { useCardWidth } from '../../src/components/graph/GraphCard';
import { MaterialSymbol } from '../../src/components/MaterialSymbol';
import { PageHeader } from '../../src/components/PageHeader';
import { SlideChoice } from '../../src/components/SlideChoice';
import { TextTabs } from '../../src/components/TextTabs';
import { TonalGroup } from '../../src/components/TonalGroup';
import { ErrorBanner, Loading, T } from '../../src/components/ui';
import { BigButton } from '../../src/features/gym/BigButton';
import { Cover } from '../../src/features/gym/Cover';
import type { DraftBlock } from '../../src/features/gym/draft';
import { MachineRows, PageRow } from '../../src/features/gym/MachineRows';
import { MuscleMap } from '../../src/features/gym/MuscleMap';
import { PlanSheet } from '../../src/features/gym/PlanSheet';
import type { PlanFocus } from '../../src/features/gym/PlanSheet';
import { Progress } from '../../src/features/gym/Progress';
import { RecentWorkoutsSheet } from '../../src/features/gym/RecentWorkouts';
import { REST_ROOM, RestFloat } from '../../src/features/gym/RestFloat';
import { ScheduleEditor } from '../../src/features/gym/ScheduleEditor';
import type { TrainingState } from '../../src/features/gym/Training';
import { showTraining } from '../../src/features/gym/trainingRoute';
import { entryOf, minutesOf } from '../../src/features/gym/trainingSteps';
import { useResting } from '../../src/features/gym/useResting';
import { useSchedule } from '../../src/features/gym/useSchedule';
import { useTodayLocal, useTodayWorkout } from '../../src/features/gym/useTodayWorkout';
import { VariationCompare } from '../../src/features/gym/VariationCompare';
import { savedToday, scheduleSplits, splitKey, variationsOf } from '../../src/features/gym/variations';
import { WorkoutLogger } from '../../src/features/gym/WorkoutLogger';
import { WorkoutSheet } from '../../src/features/gym/WorkoutSheet';
import { BarFade } from '../../src/features/today/BarFade';
import { ApiError, api } from '../../src/lib/api';
import type { ServerWorkout } from '../../src/lib/api';
import { shortDate } from '../../src/lib/format';
import { dayWord, nextTraining, splitColors, weekForecast, weekView, withThisWeek } from '../../src/lib/gymView';
import { haptics } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme, useTint } from '../../src/lib/theme';
import { openLook, tintOf } from '../../src/lib/tint';
import type { Tint } from '../../src/lib/tint';
import { GUTTER, RADIUS, SPACE } from '../../src/lib/tokens';
import { todaySplit } from '../../src/lib/workoutSchedule';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

/** Near-black, which gives the grays of a rest day in every theme. */
const NEUTRAL = '#111111';
const NO_PREVIOUS: Record<string, PreviousExerciseSets> = {};
const NO_WORKOUTS: ServerWorkout[] = [];
const NO_VARIATIONS: WorkoutVariation[] = [];
const NO_WEEK: ReturnType<typeof weekView> = [];
/** The newest workouts the page holds: over a month of training every day. */
const WORKOUTS = 50;
/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;
/** More ways to train a split than this do not fit side by side. */
const SIDE_BY_SIDE = 3;
const CLOSED: TrainingState = { open: false, at: null, peek: false };

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function recentDetail(recent: readonly ServerWorkout[] | undefined, failed: boolean, today: string): string {
  if (!recent) return failed ? 'Couldn’t load' : 'Loading…';
  const [latest] = recent;
  return latest ? `Last: ${latest.title.trim() || 'Workout'}, ${dayWord(latest.dateKey, today, shortDate)}` : 'No workouts yet';
}

/** The time now, a few times a minute while `running`. */
function useMinute(running: boolean): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((count) => count + 1), 20_000);
    return () => clearInterval(timer);
  }, [running]);
  return Date.now();
}

export default function GymTab() {
  const { preferences } = usePreferences();
  // Reachable by a deep link even while switched off.
  return preferences.gymEnabled ? <Gym /> : <Redirect href="/" />;
}

function Gym() {
  const today = useToday();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const { preferences, updatePreferences } = usePreferences();
  const unit = preferences.weightUnit;
  const [schedule, saveSchedule] = useSchedule();
  const [day, updateDay] = useTodayLocal(today, unit);
  /** Open while logging a workout outside today's plan, or another day's. */
  const [logging, setLogging] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [open, setOpen] = useState<ServerWorkout | null>(null);
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState<PlanFocus | null>(null);
  const [training, setTraining] = useState(CLOSED);
  const [version, setVersion] = useState(0);
  /** All tabs are there from the start; the body and the graphs are drawn with the first visit, a moment after the page. */
  const [seen, setSeen] = useState(false);
  useFocusEffect(
    useCallback(() => {
      const frame = requestAnimationFrame(() => setSeen(true));
      return () => cancelAnimationFrame(frame);
    }, []),
  );

  // Over midnight the last figures stay up until the new ones load, so nothing blinks.
  const analytics = useResource(`gym:${today}:90d`, () => api.gym.analytics({ dateKey: today, range: '90d' }), { keepPrevious: true });
  const workouts = useResource('gym-workouts', () => api.gym.workouts({ limit: WORKOUTS }));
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

  const scheduled = schedule ? todaySplit(schedule, today) : null;
  const splits = useMemo(() => (schedule ? scheduleSplits(schedule) : []), [schedule]);
  const colorOf = useMemo(() => (schedule ? splitColors(schedule) : new Map<string, string>()), [schedule]);
  // On a rest day: the split picked to train anyway, else one already trained today.
  const restDayPick = scheduled?.isRest
    ? (day?.split ??
      splits.find((split) => recent && variations && savedToday(recent, today, split, variationsOf(variations, split))) ??
      null)
    : null;
  const split = scheduled && !scheduled.isRest ? scheduled.label : restDayPick;
  const tint = useTint(split !== null ? colorOf.get(splitKey(split)) : scheduled?.isRest ? NEUTRAL : null);

  const workout = useTodayWorkout({
    today,
    unit,
    split,
    variations,
    workouts: recent,
    previousByExercise: data?.previousByExercise ?? NO_PREVIOUS,
    local: day,
    update: updateDay,
    paused: logging,
    onSaved: workoutSaved,
  });
  const { blocks, done, total, saved, next, versions, variation, ended, active, stepRest } = workout;
  const resting = useResting(workout.rest, () => {
    // The notification alerts when it shows; otherwise the app does.
    if (!workout.liveShowing) haptics.success();
  }) && next !== null;
  const waiting = schedule === undefined || !day || !recent || (variationList.data === undefined && !variationList.error);

  const allDone = total > 0 && done === total;
  const now = useMinute(active && done > 0);
  const minutes = active ? (minutesOf(workout.clock.startedAt, now) ?? saved?.durationMin) : saved?.durationMin;
  const sub =
    schedule === null
      ? 'Name your days, then add machines'
      : waiting
        ? ''
        : split === null
          ? ((schedule && nextTraining(schedule, today)) ?? '')
          : total === 0
            ? 'No machines yet'
            : allDone
              ? `All done${minutes ? `, ${minutes} min` : ''}`
              : done === 0
                ? `${plural(blocks.length, 'machine')}, ${plural(total, 'set')}`
                : ended
                  ? `Ended${minutes ? ` after ${minutes} min` : ''}`
                  : minutes
                    ? `${minutes} min so far`
                    : `${plural(done, 'set')} done`;

  const todayDone = saved ? allDone || ended : Boolean(recent?.some((one) => one.dateKey === today));
  const week = useMemo(
    () => (schedule ? weekView(schedule, recent ?? [], today, todayDone, variations) : NO_WEEK),
    [schedule, recent, today, todayDone, variations],
  );

  /** Opens training at a set, or where the workout stands. */
  const train = useCallback((at: string | null) => {
    setTraining({ open: true, at, peek: at !== null });
    router.navigate('/training');
  }, []);
  // Before the screen is drawn, so that training never shows an older set.
  useLayoutEffect(() => showTraining({ workout, tint, unit, resting, state: training, onState: setTraining }), [workout, tint, unit, resting, training]);
  useLayoutEffect(() => () => showTraining(null), []);

  /** Set by tapping the live workout notification: this page's own leads into training, the logger's into the logger. */
  const { workout: resume } = useLocalSearchParams<{ workout?: string }>();
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (resume !== 'resume' && resume !== 'train') return;
    if (resume === 'resume') setLogging(true);
    else setWanted(true);
    router.setParams({ workout: undefined });
  }, [resume]);
  useEffect(() => {
    if (!wanted || waiting) return;
    setWanted(false);
    if (total > 0) train(null);
  }, [wanted, waiting, total, train]);

  const openSchedule = useCallback(() => setEditing(true), []);
  const openMachine = useCallback((block: DraftBlock) => {
    haptics.tap();
    train(entryOf(block)?.key ?? null);
  }, [train]);
  const start = () => {
    haptics.tap();
    train(null);
  };
  const pickSplit = (picked: string) => {
    haptics.select();
    updateDay((current) => ({ ...current, split: picked === split ? null : picked, variationId: null }));
  };

  const weeks = useMemo(() => (data ? (recent ? withThisWeek(data.weeklyVolume, recent, WORKOUTS) : data.weeklyVolume) : []), [data, recent]);
  const forecast = useMemo(
    () => (schedule && recent ? weekForecast(schedule, recent, today, weeks.at(-1)?.totalVolumeKg ?? 0, todayDone, variations) : null),
    [schedule, recent, today, weeks, todayDone, variations],
  );
  const own = useTint();
  const ownLook = openLook(own, colors);

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: barSpace + SPACE.xxl + (resting && !training.open ? REST_ROOM : 0) }}
        refreshControl={
          <RefreshControl
            refreshing={analytics.refreshing}
            onRefresh={() => {
              void analytics.refresh();
              void workouts.reload();
              void variationList.reload();
              setVersion((value) => value + 1);
            }}
            colors={[colors.ink]}
            progressBackgroundColor={colors.sheet}
          />
        }
      >
        <PageHeader title="Gym" />
        <ErrorBanner message={analytics.error ?? workouts.error} onRetry={changed} />
        {/* Nothing until storage answers, so the page never flashes the setup. */}
        {schedule === undefined ? null : (
          <Cover
            today={today}
            name={schedule === null ? 'No plan yet' : (split ?? 'Rest day')}
            sub={sub}
            tint={tint}
            sets={split !== null && !waiting ? { done, total } : null}
            week={week}
            onWeek={openSchedule}
          />
        )}
        {schedule === null ? <BigButton label="Plan your week" tint={tint} onPress={openSchedule} style={styles.start} /> : null}
        {scheduled?.isRest && splits.length > 0 ? (
          <>
            <Heading title={split === null ? 'Train anyway?' : 'Training anyway'} />
            <AnywayTiles splits={splits} chosen={split} colorOf={colorOf} onPick={pickSplit} />
          </>
        ) : null}
        {split !== null ? (
          <>
            {versions.length > 1 ? (
              <VersionChoice
                versions={versions}
                value={variation?.id ?? ''}
                tint={tint}
                onChange={(id) => {
                  workout.setVariation(id);
                  setTraining(CLOSED);
                }}
              />
            ) : null}
            {waiting || total > 0 ? (
              <BigButton label={allDone ? 'See workout' : done > 0 ? 'Continue' : 'Start'} tint={tint} disabled={waiting} onPress={start} style={styles.start} />
            ) : variations ? (
              <BigButton label={`Add ${split} exercises`} tint={tint} onPress={() => setPlanning({ split, variationId: variation?.id ?? null })} style={styles.start} />
            ) : null}
            {total > 0 ? (
              <>
                <Heading title="Machines">
                  <View style={styles.units}>
                    <SlideChoice label="Weight unit" options={UNITS} value={unit} onChange={(weightUnit) => updatePreferences({ weightUnit })} tint={tint} />
                  </View>
                </Heading>
                <MachineRows blocks={blocks} lastTime={workout.lastTime} unit={unit} tint={tint} onOpen={openMachine} />
                {active ? <BigButton quiet label="End workout" tint={tint} height={56} onPress={workout.end} style={styles.start} /> : null}
              </>
            ) : null}
          </>
        ) : null}
        <View style={{ height: split === null && !scheduled?.isRest ? SPACE.sm : SPACE.lg }} />
        <TonalGroup>
          <PageRow
            title="Log another workout"
            sub="Any day, any machine"
            onPress={() => setLogging(true)}
            badge={<Badge shape="clover" size={52} {...ownLook} icon={(ink) => <MaterialSymbol name="add" color={ink} size={28} />} />}
          />
          <PageRow
            title="Recent workouts"
            sub={recentDetail(recent, Boolean(workouts.error), today)}
            onPress={() => setHistoryOpen(true)}
            badge={<Badge shape="clover" size={52} {...ownLook} label={String(data?.summary.totalWorkouts ?? recent?.length ?? '–')} />}
          />
        </TonalGroup>

        {seen ? <MuscleMap workouts={recent} today={today} /> : null}
        {!seen ? null : data ? (
          <>
            <Progress
              today={today}
              unit={unit}
              exercises={data.loggedExercises}
              workouts={recent ?? NO_WORKOUTS}
              variations={variations ?? NO_VARIATIONS}
              colorOf={colorOf}
              weeks={weeks}
              forecast={forecast}
              summary={data.summary}
              version={version}
            />
            {variations ? <VariationCompare today={today} unit={unit} variations={variations} colorOf={colorOf} version={version} /> : null}
          </>
        ) : analytics.error ? null : (
          <Loading />
        )}
      </ScrollView>
      <BarFade height={barSpace + ABOVE_BAR} />
      {resting && workout.rest && next && !training.open ? (
        <RestFloat
          rest={workout.rest}
          next={`Next: ${next.exercise}, ${next.label}`}
          tint={tint}
          onOpen={start}
          onAdjust={(byMs) => stepRest({ type: 'adjust', byMs, at: Date.now() })}
          onSkip={() => stepRest({ type: 'skip', at: Date.now() })}
        />
      ) : null}

      {editing && schedule !== undefined ? (
        <ScheduleEditor
          initial={schedule}
          variations={variations}
          onEditSplit={(name) => setPlanning({ split: name, variationId: null })}
          onSave={saveSchedule}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {/* Over the schedule when opened from it, so that stays in place underneath. */}
      {planning ? (
        <PlanSheet
          variations={variations ?? []}
          focus={planning}
          onSaved={variationSaved}
          onChanged={variationsChanged}
          onClose={() => setPlanning(null)}
        />
      ) : null}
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
      {historyOpen ? (
        <RecentWorkoutsSheet
          recent={recent}
          error={workouts.error}
          unit={unit}
          onOpen={setOpen}
          onLog={() => {
            setHistoryOpen(false);
            setLogging(true);
          }}
          onRetry={reloadWorkouts}
          onClose={() => setHistoryOpen(false)}
        />
      ) : null}
      {open ? (
        <WorkoutSheet
          workout={open}
          unit={unit}
          onClose={() => setOpen(null)}
          onChanged={changed}
          onWorkoutSaved={workoutSaved}
        />
      ) : null}
    </View>
  );
}

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.heading}>
      <T accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title}>
        {title}
      </T>
      {children}
    </View>
  );
}

/** The splits of the week, to train one on a rest day. A second tap takes it back. */
function AnywayTiles({ splits, chosen, colorOf, onPick }: { splits: readonly string[]; chosen: string | null; colorOf: ReadonlyMap<string, string>; onPick: (split: string) => void }) {
  const { colors, mode } = useTheme();
  const width = useCardWidth();
  const across = Math.min(3, splits.length);
  const each = Math.floor((width - (across - 1) * SPACE.sm) / across);
  return (
    <View style={styles.tiles}>
      {splits.map((split) => {
        const tint = tintOf(mode, colorOf.get(splitKey(split)), colors);
        const on = chosen !== null && splitKey(split) === splitKey(chosen);
        return (
          <Pressable
            key={split}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onPick(split)}
            style={({ pressed }) => [styles.tile, { width: each, backgroundColor: on ? tint.tone : tint.stage, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          >
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2} color={on ? tint.onTone : tint.tone} style={styles.tileName}>
              {split}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The ways a split is trained, such as Pull A and Pull B. */
function VersionChoice({ versions, value, tint, onChange }: { versions: readonly WorkoutVariation[]; value: string; tint: Tint; onChange: (id: string) => void }) {
  const options = versions.map(({ id, name }) => ({ value: id, label: name }));
  return versions.length > SIDE_BY_SIDE ? (
    <View style={styles.manyVersions}>
      <TextTabs label="Which version" options={options} value={value} onChange={onChange} color={tint.tone} />
    </View>
  ) : (
    <View style={styles.versions}>
      <SlideChoice tall label="Which version" options={options} value={value} onChange={onChange} tint={tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  start: { marginHorizontal: SPACE.lg, marginTop: SPACE.sm },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md, paddingLeft: GUTTER, paddingRight: SPACE.lg, paddingTop: SPACE.xxl, paddingBottom: SPACE.md },
  title: { flexShrink: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  units: { width: 112 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, paddingHorizontal: SPACE.lg },
  tile: { height: 84, borderRadius: RADIUS.group, justifyContent: 'flex-end', paddingHorizontal: 14, paddingBottom: SPACE.md },
  tileName: { fontSize: 19, lineHeight: 25, fontWeight: '700' },
  versions: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.md },
  manyVersions: { paddingTop: SPACE.sm },
});
