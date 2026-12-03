/** "Today · Push": the weekly split, today's place in it, and its editor. */
import { CalendarDays, Check, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { Button, Field, GUTTER, ListRow, PillRow, Row, Sheet, T } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { usePreferences } from '../../lib/preferences';
import { STORAGE_KEYS } from '../../lib/storage';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';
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

export function WorkoutScheduleCard({
  today,
  trainedToday,
  onStart,
}: {
  today: string;
  /** A workout is already logged for today. */
  trainedToday: boolean;
  /** Opens the logger titled with today's split. */
  onStart: (title: string) => void;
}) {
  const { user } = useAuth();
  const { preferences, synced, updatePreferences } = usePreferences();
  const [local, saveLocal] = useAccountValue(STORAGE_KEYS.workoutSchedule, parseSchedule);
  const [editing, setEditing] = useState(false);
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
          detail="See today’s split every time you open Gym"
          onPress={() => setEditing(true)}
        />
        {editor}
      </>
    );
  }

  const split = todaySplit(schedule, today);
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: 16, gap: 12 }}>
      <Row style={{ gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T variant="caption">{`Today · ${WEEKDAY_NAMES[split.weekday]}`}</T>
          <T variant="heading" numberOfLines={1}>
            {split.label}
          </T>
        </View>
        {trainedToday ? <DoneBadge /> : null}
        <Button small variant="ghost" label="Edit" onPress={() => setEditing(true)} />
      </Row>
      <WeekStrip schedule={schedule} todayWeekday={split.weekday} onPress={() => setEditing(true)} />
      {!split.isRest && !trainedToday ? (
        <Button icon={Play} label={`Start ${split.label}`} onPress={() => onStart(split.label)} />
      ) : null}
      {editor}
    </View>
  );
}

function DoneBadge() {
  const { colors } = useTheme();
  return (
    <Row style={{ gap: 4 }}>
      <Check size={16} color={colors.done} strokeWidth={2.6} />
      <T variant="label" color={colors.done}>
        Done
      </T>
    </Row>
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
  onSave,
  onClose,
}: {
  initial: WeeklySchedule | null;
  /** Null clears the schedule. */
  onSave: (schedule: ScheduleDay[] | null) => void;
  onClose: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const [days, setDays] = useState<ScheduleDay[]>(() => (initial ? [...initial] : emptySchedule()));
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
      <T variant="label">Name each day, like “Chest & Triceps” or “Cardio”.</T>
      {WEEK_ORDER.map((weekday) => {
        const day = days[weekday];
        return (
          <Row key={weekday} style={{ gap: 12 }}>
            <T variant="strong" style={{ width: 40 }}>
              {WEEKDAY_NAMES[weekday].slice(0, 3)}
            </T>
            <View style={{ flex: 1 }}>
              <Field
                accessibilityLabel={`${WEEKDAY_NAMES[weekday]} workout`}
                value={day.isRest ? '' : day.label}
                editable={!day.isRest}
                placeholder={day.isRest ? 'Rest day' : 'Workout'}
                maxLength={MAX_SPLIT_LABEL}
                onChangeText={(label) => setDay(weekday, { label })}
                style={day.isRest && { backgroundColor: surfaces.sunken, borderColor: colors.hairline }}
              />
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
    </Sheet>
  );
}
