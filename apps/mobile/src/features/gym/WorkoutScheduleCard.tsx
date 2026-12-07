/** "Monday · Pull": the weekly split, today's machines, and the week's editors. */
import type { PreviousExerciseSets, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { CalendarDays } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { Button, Field, GUTTER, ListRow, PillRow, Row, Sheet, T } from '../../components/ui';
import type { ServerWorkout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { usePreferences } from '../../lib/preferences';
import { STORAGE_KEYS } from '../../lib/storage';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { useAccountValue } from '../../lib/useAccountValue';
import {
  MAX_SPLIT_LABEL,
  SCHEDULE_TEMPLATES,
  WEEKDAY_NAMES,
  WEEK_ORDER,
  dayLabel,
  emptySchedule,
  matchTemplate,
  normalizeSchedule,
  parseSchedule,
  todaySplit,
} from '../../lib/workoutSchedule';
import type { ScheduleDay, ScheduleTemplateId, WeeklySchedule } from '../../lib/workoutSchedule';
import { templateForSplit } from './draft';
import { PlanSheet } from './PlanSheet';
import type { PlanFocus } from './PlanSheet';
import { SPLITS } from './shared';
import { TodayWorkout, useTodayLocal } from './TodayWorkout';
import { defaultVariation, savedToday, scheduleSplits, variationsOf } from './variations';

export function WorkoutScheduleCard({
  today,
  unit,
  variations,
  workouts,
  previousByExercise,
  paused,
  onWorkoutSaved,
  onVariationSaved,
  onVariationsChanged,
}: {
  today: string;
  unit: WeightUnit;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  /** Recent workouts: today's is the one being trained, and a split's last one can seed its machines. */
  workouts: readonly ServerWorkout[] | undefined;
  previousByExercise: Record<string, PreviousExerciseSets>;
  /** The logger is open. */
  paused: boolean;
  onWorkoutSaved: (id: string, workout: ServerWorkout | null) => void;
  onVariationSaved: (variation: WorkoutVariation) => void;
  onVariationsChanged: () => void;
}) {
  const { user } = useAuth();
  const { preferences, synced, updatePreferences } = usePreferences();
  const [local, saveLocal] = useAccountValue(STORAGE_KEYS.workoutSchedule, parseSchedule);
  const [day, updateDay] = useTodayLocal(today, unit);
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState<PlanFocus | null>(null);
  /** The account whose device-only schedule has already been sent up. */
  const migratedFor = useRef<string | null>(null);

  // `undefined` means the server predates schedule sync, so the device copy is all there is.
  const remote = preferences.workoutSchedule;
  const schedule = remote ?? local;

  // Keep the device copy matching the server so the card still opens offline.
  useEffect(() => {
    if (!remote || local === undefined) return;
    if (JSON.stringify(remote) !== JSON.stringify(local)) saveLocal([...remote]);
  }, [remote, local, saveLocal]);

  // A schedule saved before sync existed: the server answered with none, so send it up once.
  useEffect(() => {
    if (!user || !synced || remote !== null || !local || migratedFor.current === user.id) return;
    migratedFor.current = user.id;
    updatePreferences({ workoutSchedule: local });
  }, [user, synced, remote, local, updatePreferences]);

  // Nothing until storage answers, so the row never flashes the setup prompt.
  if (schedule === undefined) return null;

  const editor = editing ? (
    <ScheduleEditor
      initial={schedule}
      variations={variations}
      onVariationsChanged={onVariationsChanged}
      onSave={(next) => {
        saveLocal(next);
        if (remote !== undefined) updatePreferences({ workoutSchedule: next });
        haptics.success();
        toast(next ? 'Schedule saved' : 'Schedule cleared');
      }}
      onClose={() => setEditing(false)}
    />
  ) : null;

  if (!schedule) {
    return (
      <>
        <ListRow
          icon={CalendarDays}
          title="Set your weekly workout schedule"
          detail="Name each day, then add its machines"
          onPress={() => setEditing(true)}
        />
        {editor}
      </>
    );
  }

  return (
    <TodayCard
      today={today}
      unit={unit}
      schedule={schedule}
      variations={variations}
      workouts={workouts}
      previousByExercise={previousByExercise}
      day={day}
      updateDay={updateDay}
      paused={paused}
      onWorkoutSaved={onWorkoutSaved}
      onVariationSaved={onVariationSaved}
      onEditWeek={() => setEditing(true)}
      onPlan={setPlanning}
    >
      {editor}
      {planning ? (
        <PlanSheet
          splits={scheduleSplits(schedule)}
          variations={variations ?? []}
          focus={planning}
          onChanged={onVariationsChanged}
          onClose={() => setPlanning(null)}
        />
      ) : null}
    </TodayCard>
  );
}

function TodayCard({
  today,
  unit,
  schedule,
  variations,
  workouts,
  previousByExercise,
  day,
  updateDay,
  paused,
  onWorkoutSaved,
  onVariationSaved,
  onEditWeek,
  onPlan,
  children,
}: {
  today: string;
  unit: WeightUnit;
  schedule: WeeklySchedule;
  variations: readonly WorkoutVariation[] | undefined;
  workouts: readonly ServerWorkout[] | undefined;
  previousByExercise: Record<string, PreviousExerciseSets>;
  day: ReturnType<typeof useTodayLocal>[0];
  updateDay: ReturnType<typeof useTodayLocal>[1];
  paused: boolean;
  onWorkoutSaved: (id: string, workout: ServerWorkout | null) => void;
  onVariationSaved: (variation: WorkoutVariation) => void;
  onEditWeek: () => void;
  onPlan: (focus: PlanFocus) => void;
  children: ReactNode;
}) {
  const scheduled = todaySplit(schedule, today);
  const splits = useMemo(() => scheduleSplits(schedule), [schedule]);
  // On a rest day: the split picked to train anyway, else one already trained today.
  const restDayPick = scheduled.isRest
    ? (day?.split ??
      splits.find((split) => workouts && variations && savedToday(workouts, today, split, variationsOf(variations, split))) ??
      null)
    : null;
  const split = scheduled.isRest ? restDayPick : scheduled.label;
  const template = useMemo(
    () =>
      split
        ? templateForSplit(
            (workouts ?? []).filter((workout) => workout.dateKey !== today),
            split,
            SPLITS.map((s) => s.value),
          )
        : null,
    [workouts, today, split],
  );

  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, gap: SPACE.md }}>
      <Row style={{ gap: SPACE.sm }}>
        <View style={{ flex: 1 }}>
          <T variant="caption">{`Today · ${WEEKDAY_NAMES[scheduled.weekday]}${scheduled.isRest && split ? ' · Rest day' : ''}`}</T>
          <T variant="heading" numberOfLines={1}>
            {split ?? 'Rest day'}
          </T>
        </View>
        <Button small variant="ghost" label="Week" onPress={onEditWeek} />
      </Row>
      <WeekStrip schedule={schedule} todayWeekday={scheduled.weekday} onPress={onEditWeek} />
      {scheduled.isRest && splits.length > 0 ? (
        <View style={{ gap: SPACE.xs }}>
          <T variant="label">{split ? 'Training anyway' : 'Train anyway?'}</T>
          <View style={{ marginHorizontal: -GUTTER, marginVertical: -SPACE.sm }}>
            <PillRow
              options={splits.map((label) => ({ value: label, label }))}
              value={split}
              onChange={(picked) => updateDay((current) => ({ ...current, split: picked === split ? null : picked, variationId: null }))}
            />
          </View>
        </View>
      ) : null}
      {split && day ? (
        <TodayWorkout
          key={split}
          today={today}
          unit={unit}
          split={split}
          variations={variations}
          workouts={workouts}
          template={template}
          previousByExercise={previousByExercise}
          local={day}
          update={updateDay}
          paused={paused}
          onSaved={onWorkoutSaved}
          onVariationSaved={onVariationSaved}
          onPlan={(variationId) => onPlan({ split, variationId })}
        />
      ) : null}
      {children}
    </View>
  );
}

function WeekStrip({
  schedule,
  todayWeekday,
  onPress,
}: {
  schedule: WeeklySchedule;
  todayWeekday: number;
  onPress: () => void;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Edit your weekly schedule"
      accessibilityLabel={WEEK_ORDER.map((weekday) => {
        const day = schedule[weekday];
        return `${WEEKDAY_NAMES[weekday]} ${day.isRest ? 'rest' : dayLabel(day)}`;
      }).join(', ')}
      onPress={onPress}
      style={{ flexDirection: 'row', gap: 4 }}
    >
      {WEEK_ORDER.map((weekday) => {
        const isToday = weekday === todayWeekday;
        const isRest = schedule[weekday].isRest;
        return (
          <View
            key={weekday}
            style={{
              flex: 1,
              alignItems: 'center',
              gap: 6,
              paddingVertical: 8,
              borderRadius: RADIUS.md,
              backgroundColor: isToday ? surfaces.sunken : 'transparent',
            }}
          >
            <T variant="label" color={isToday ? colors.ink : undefined} style={isToday && { fontWeight: '700' }}>
              {WEEKDAY_NAMES[weekday][0]}
            </T>
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: RADIUS.pill,
                backgroundColor: isRest ? 'transparent' : colors.ink,
                borderWidth: 1,
                borderColor: isRest ? colors.strong : colors.ink,
              }}
            />
          </View>
        );
      })}
    </Pressable>
  );
}

function ScheduleEditor({
  initial,
  variations,
  onVariationsChanged,
  onSave,
  onClose,
}: {
  initial: WeeklySchedule | null;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  onVariationsChanged: () => void;
  /** Null clears the schedule. */
  onSave: (schedule: ScheduleDay[] | null) => void;
  onClose: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const [days, setDays] = useState<ScheduleDay[]>(() => (initial ? [...initial] : emptySchedule()));
  const [planning, setPlanning] = useState<PlanFocus | null>(null);
  const template = matchTemplate(days);

  const finish = (schedule: ScheduleDay[] | null) => {
    onSave(schedule);
    onClose();
  };
  const setDay = (weekday: number, patch: Partial<ScheduleDay>) =>
    setDays((current) => current.map((day, index) => (index === weekday ? { ...day, ...patch } : day)));
  const applyTemplate = (id: ScheduleTemplateId) => {
    const picked = SCHEDULE_TEMPLATES.find((t) => t.id === id);
    if (picked) setDays(picked.days.map((day) => ({ ...day })));
  };

  return (
    <Sheet
      visible
      full
      title="Weekly schedule"
      onClose={onClose}
      footer={
        <>
          <Button
            label="Save schedule"
            disabled={days.every((day) => day.isRest)}
            onPress={() => finish(normalizeSchedule(days))}
          />
          {initial ? <Button small variant="ghost" label="Clear schedule" onPress={() => finish(null)} /> : null}
        </>
      }
    >
      <View style={{ gap: 4, marginHorizontal: -GUTTER }}>
        <T variant="label" style={{ paddingHorizontal: GUTTER }}>
          Start from a template
        </T>
        <PillRow
          options={SCHEDULE_TEMPLATES.map((t) => ({ value: t.id, label: t.name }))}
          value={template}
          onChange={applyTemplate}
        />
      </View>
      <T variant="label">Name each day, like “Pull” or “Chest & Triceps”, then add the machines you train that day.</T>
      {WEEK_ORDER.map((weekday) => {
        const day = days[weekday];
        return (
          <Row key={weekday} style={{ gap: 12 }}>
            <T variant="strong" style={{ width: 40 }}>
              {WEEKDAY_NAMES[weekday].slice(0, 3)}
            </T>
            <View style={{ flex: 1, gap: SPACE.xs }}>
              <Field
                accessibilityLabel={`${WEEKDAY_NAMES[weekday]} workout`}
                value={day.isRest ? '' : day.label}
                editable={!day.isRest}
                placeholder={day.isRest ? 'Rest day' : 'Workout'}
                maxLength={MAX_SPLIT_LABEL}
                onChangeText={(label) => setDay(weekday, { label })}
                style={day.isRest && { backgroundColor: surfaces.sunken, borderColor: colors.hairline }}
              />
              {day.isRest || !variations ? null : (
                <DayMachines
                  split={dayLabel(day)}
                  variations={variations}
                  onPress={() => setPlanning({ split: dayLabel(day), variationId: null })}
                />
              )}
            </View>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Switch
                accessibilityLabel={`${WEEKDAY_NAMES[weekday]} rest day`}
                value={Boolean(day.isRest)}
                onValueChange={(isRest) => {
                  haptics.select();
                  setDay(weekday, { isRest });
                }}
                trackColor={{ true: surfaces.primary, false: colors.strong }}
                thumbColor={day.isRest ? colors.onPrimary : '#FFFFFF'}
              />
              <T variant="caption">Rest</T>
            </View>
          </Row>
        );
      })}
      {planning ? (
        <PlanSheet
          splits={scheduleSplits(days)}
          variations={variations ?? []}
          focus={planning}
          onChanged={onVariationsChanged}
          onClose={() => setPlanning(null)}
        />
      ) : null}
    </Sheet>
  );
}

/** "Pull A · 5 machines", tapped to edit them. */
function DayMachines({
  split,
  variations,
  onPress,
}: {
  split: string;
  variations: readonly WorkoutVariation[];
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const planned = defaultVariation(variationsOf(variations, split));
  const count = planned?.exercises.length ?? 0;
  const summary = planned && count ? `${planned.name} · ${count} ${count === 1 ? 'machine' : 'machines'}` : 'No machines yet';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${split} machines: ${summary}`}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      hitSlop={4}
      style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, paddingHorizontal: SPACE.xs }}
    >
      <T variant="caption" numberOfLines={1} style={{ flex: 1 }}>
        {summary}
      </T>
      <T variant="label" color={colors.ink}>
        {count ? 'Edit machines' : 'Add machines'}
      </T>
    </Pressable>
  );
}
