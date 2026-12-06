/** "Today · Push": the weekly split, today's place in it, its variations, and its editors. */
import type { WorkoutVariation } from '@progress-graph/core';
import { CalendarDays, Play, RotateCcw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { Button, Field, GUTTER, ListRow, PillRow, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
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
import { SPLITS } from './shared';
import {
  defaultVariation,
  exercisesFromSets,
  nextVariationName,
  savedToday,
  scheduleSplits,
  variationsOf,
} from './variations';
import type { WorkoutStart } from './variations';

export function WorkoutScheduleCard({
  today,
  variations,
  workouts,
  onStart,
  onVariationsChanged,
}: {
  today: string;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  /** Recent workouts: today's saved one is continued, and the split's last one fills a fresh start. */
  workouts: readonly ServerWorkout[] | undefined;
  onStart: (start: WorkoutStart) => void;
  onVariationsChanged: () => void;
}) {
  const { user } = useAuth();
  const { preferences, synced, updatePreferences } = usePreferences();
  const [local, saveLocal] = useAccountValue(STORAGE_KEYS.workoutSchedule, parseSchedule);
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false);
  /** The variation chip tapped today; null follows today's saved workout, else the default. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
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
  const own = variations ? variationsOf(variations, split.label) : [];
  const saved = split.isRest || !workouts ? null : savedToday(workouts, today, split.label, own);
  const savedVariation = own.find((variation) => variation.id === saved?.variationId) ?? null;
  // Tapping another chip starts that variation; the saved workout stays as it is.
  const continuing = saved && (chosen === null || chosen === (saved.variationId ?? null)) ? saved : null;
  const picked = own.find((variation) => variation.id === chosen) ?? savedVariation ?? defaultVariation(own);
  const template =
    split.isRest || continuing || own.length
      ? null
      : templateForSplit([...(workouts ?? [])], split.label, SPLITS.map((s) => s.value));
  const firstName = nextVariationName(split.label, []);

  const start = () => {
    if (continuing) onStart({ kind: 'continue', workout: continuing });
    else if (picked) onStart({ kind: 'variation', variation: picked });
    else onStart({ kind: 'split', title: split.label, template });
  };

  const saveFirstVariation = async () => {
    if (!template) return;
    setSaving(true);
    try {
      await api.gym.createVariation({ split: split.label, name: firstName, exercises: exercisesFromSets(template.sets) });
      haptics.success();
      toast(`Saved as ${firstName}`);
      onVariationsChanged();
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, gap: SPACE.md }}>
      <Row style={{ gap: SPACE.sm }}>
        <View style={{ flex: 1 }}>
          <T variant="caption">{`Today · ${WEEKDAY_NAMES[split.weekday]}`}</T>
          <T variant="heading" numberOfLines={1}>
            {split.label}
          </T>
        </View>
        {variations ? <Button small variant="ghost" label="Machines" onPress={() => setPlanning(true)} /> : null}
        <Button small variant="ghost" label="Edit" onPress={() => setEditing(true)} />
      </Row>
      <WeekStrip schedule={schedule} todayWeekday={split.weekday} onPress={() => setEditing(true)} />
      {!split.isRest && own.length > 0 ? (
        <View style={{ marginHorizontal: -GUTTER, marginVertical: -SPACE.sm }}>
          <PillRow
            options={own.map((variation) => ({
              value: variation.id,
              label: variation.isDefault ? `★ ${variation.name}` : variation.name,
            }))}
            value={continuing ? (continuing.variationId ?? null) : (picked?.id ?? null)}
            onChange={setChosen}
          />
        </View>
      ) : null}
      {split.isRest ? null : (
        <Button
          icon={continuing ? RotateCcw : Play}
          label={
            continuing
              ? `Continue ${savedVariation?.name ?? continuing.title.trim()}`
              : `Start ${picked?.name ?? split.label}`
          }
          onPress={start}
        />
      )}
      {template && variations ? (
        <Button small variant="ghost" label={`Save these machines as ${firstName}`} loading={saving} onPress={saveFirstVariation} />
      ) : null}
      {editor}
      {planning ? (
        <PlanSheet
          splits={scheduleSplits(schedule)}
          variations={variations ?? []}
          onChanged={onVariationsChanged}
          onClose={() => setPlanning(false)}
        />
      ) : null}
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
