/** Names every day of the week and leads to its exercises. */
import type { WorkoutVariation } from '@progress-graph/core';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Field, GUTTER, PillRow, Row, Sheet, T, Toggle } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';
import {
  MAX_SPLIT_LABEL,
  SCHEDULE_TEMPLATES,
  WEEKDAY_NAMES,
  WEEK_ORDER,
  dayLabel,
  emptySchedule,
  matchTemplate,
  normalizeSchedule,
} from '../../lib/workoutSchedule';
import type { ScheduleDay, ScheduleTemplateId, WeeklySchedule } from '../../lib/workoutSchedule';
import { defaultVariation, variationsOf } from './variations';

export function ScheduleEditor({
  initial,
  variations,
  onEditSplit,
  onSave,
  onClose,
}: {
  initial: WeeklySchedule | null;
  /** Undefined until loaded, and from servers that predate variations. */
  variations: readonly WorkoutVariation[] | undefined;
  onEditSplit: (split: string) => void;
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
      <T variant="label">Name each day, like “Push”, “Pull”, or “Legs”, then add the exercises for that day.</T>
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
                <DayExercises
                  split={dayLabel(day)}
                  variations={variations}
                  onPress={() => onEditSplit(dayLabel(day))}
                />
              )}
            </View>
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Toggle
                label={`${WEEKDAY_NAMES[weekday]} rest day`}
                value={Boolean(day.isRest)}
                onChange={(isRest) => setDay(weekday, { isRest })}
              />
              <T variant="caption">Rest</T>
            </View>
          </Row>
        );
      })}
    </Sheet>
  );
}

/** "5 exercises · Edit", tapped to configure that split's exercises. */
function DayExercises({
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
  const summary = count ? `${count} ${count === 1 ? 'exercise' : 'exercises'}` : 'No exercises yet';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${split} exercises: ${summary}`}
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
        {count ? 'Edit exercises' : 'Add exercises'}
      </T>
    </Pressable>
  );
}
