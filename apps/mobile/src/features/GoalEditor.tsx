import { GOAL_PRIORITIES, PRIORITY_LABEL, addDays, priorityOfWeight, repeatHint, repeatOf, weightForPriority } from '@progress-graph/core';
import type { Collection, GoalPriority, Repeat } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { SlideChoice } from '../components/SlideChoice';
import { TimeWheelPicker } from '../components/TimeWheelPicker';
import { Button, Field, PillRow, Row, Sheet, T, Toggle } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import type { ServerGoal, ServerReminder } from '../lib/api';
import { parseRule, sourceDraft } from '../lib/autoGoals';
import type { AutoRule, SourceDraft } from '../lib/autoGoals';
import { todayKey } from '../lib/format';
import { setGoalRule, useGoalLinks } from '../lib/goalLinks';
import type { GoalPatch } from '../lib/goalList';
import { haptics, toast } from '../lib/haptics';
import { syncReminders } from '../lib/notifications';
import { parseTime } from '../lib/reminderPlan';
import { useTheme } from '../lib/theme';
import { scheduleWidgetRefresh } from '../widgets/refreshWidgets';
import { AutoGoalPicker, AutoGoalRow } from './AutoGoalPicker';
import { collectionColor } from './collections/shared';
import { DayField } from './DayField';
import { ScheduleFields } from './ScheduleFields';
import { syncAutoGoals } from './syncAutoGoals';

const REPEATS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'once', label: 'Once' },
] as const;

const PRIORITIES = GOAL_PRIORITIES.map((value) => ({ value, label: PRIORITY_LABEL[value] }));

/**
 * Create or edit a goal and its optional reminder. Mount it only while open so
 * the form starts from the goal passed in.
 */
export function GoalEditor({
  goal,
  reminders,
  defaultRepeat,
  defaultCollectionId,
  onClose,
  onSaved,
  applyLocally,
}: {
  goal?: ServerGoal;
  /** Reminders linked to this goal. */
  reminders: ServerReminder[];
  defaultRepeat: Repeat;
  /** Preselected for a new goal. */
  defaultCollectionId?: string;
  onClose: () => void;
  onSaved: () => void;
  /** Shows an archive, restore or delete at once. Returns how to undo it if the server refuses. */
  applyLocally: (goalId: string, patch: GoalPatch) => () => void;
}) {
  const { colors } = useTheme();
  const reminder = reminders[0];
  const linked = useGoalLinks().find((link) => link.goalId === goal?.id);
  const [selection, setSelection] = useState<AutoRule | null>();
  const [draft, setDraft] = useState<SourceDraft | null>(null);
  const selectedRule = selection === undefined ? linked ?? null : selection;
  const [title, setTitle] = useState(goal?.title ?? '');
  const [category, setCategory] = useState(goal?.category ?? 'General');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [repeat, setRepeat] = useState<Repeat>(goal ? repeatOf(goal) : defaultRepeat);
  const once = repeat === 'once';
  /** A one-day goal is a daily goal that counts on its day only. */
  const cadence = once ? 'daily' : repeat;
  const today = todayKey();
  const [day, setDay] = useState(() => goal?.onDate ?? addDays(today, 1));
  /** The day of a goal that is over can stay as it is, with the reminder it had. */
  const over = once && day < today;
  const rule = selectedRule && cadence === 'daily' ? { ...selectedRule, days: 1 } : selectedRule;
  const [priority, setPriority] = useState<GoalPriority>(goal ? priorityOfWeight(goal.weight) : 'medium');
  const [remind, setRemind] = useState(reminder?.enabled ?? false);
  const [time, setTime] = useState(reminder?.timeOfDay ?? '08:00');
  const [days, setDays] = useState<number[]>(reminder?.daysOfWeek ?? []);
  const [busy, setBusy] = useState(false);
  const [collectionId, setCollectionId] = useState<string | null>(
    goal ? (goal.collectionId ?? null) : (defaultCollectionId ?? null),
  );
  const [collections, setCollections] = useState<Collection[]>([]);
  useEffect(() => {
    // Without the list the picker stays hidden and the goal keeps its collection.
    api.collections
      .list({ dateKey: todayKey() })
      .then((result) => setCollections(result.collections))
      .catch(() => {});
  }, []);
  const archived = Boolean(goal?.archivedAt && !goal.onDate);

  const finish = (message: string) => {
    haptics.success();
    toast(message);
    scheduleWidgetRefresh();
    onSaved();
    onClose();
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!title.trim()) return Alert.alert('Name your goal', 'A title is required.');
    const clock = parseTime(time);
    if (remind && !clock) return Alert.alert('Check the reminder time');
    if (over && day !== goal?.onDate) return Alert.alert('Pick today or a later day');
    const now = new Date();
    const newTime = day !== goal?.onDate || !reminder?.enabled || time !== reminder.timeOfDay;
    if (once && remind && clock && day === today && newTime && clock.hour * 60 + clock.minute <= now.getHours() * 60 + now.getMinutes()) {
      return Alert.alert('That time has passed today');
    }
    const parsed = parseRule(sourceDraft(rule), cadence);
    if (typeof parsed === 'string') return Alert.alert(parsed);
    run(async () => {
      // Sent only when it changes anything, so an older server still accepts the goal.
      const moved = collectionId !== (goal?.collectionId ?? null);
      const fields = {
        title: title.trim(),
        category: category.trim() || 'General',
        cadence,
        weight: weightForPriority(priority, goal?.weight),
        ...(moved ? { collectionId } : {}),
      };
      const { goal: stored } = goal
        ? await api.goals.update(goal.id, {
            ...fields,
            description: description.trim() || null,
            ...(goal.onDate ? { onDate: once ? day : null } : {}),
          })
        : await api.goals.create({
            ...fields,
            description: description.trim() || undefined,
            ...(once ? { onDate: day } : {}),
          });

      // The goal is saved. A local link or reminder failure must not invite a duplicate.
      try {
        await setGoalRule(stored.id, parsed, false, goal?.cadence !== cadence);
        if (parsed) void syncAutoGoals();
      } catch (error) {
        Alert.alert('Goal saved, source unchanged', errorMessage(error));
      }
      try {
        const schedule = {
          timeOfDay: time,
          daysOfWeek: once ? [] : days,
          enabled: true,
          ...(once ? { dateKey: day } : goal?.onDate ? { dateKey: null } : {}),
        };
        if (over) {
          // Nothing left to remind about.
        } else if (remind && reminder) {
          const renamed = reminder.title === goal?.title ? { title: stored.title } : {};
          await api.reminders.update(reminder.id, { ...schedule, ...renamed });
        } else if (remind) {
          await api.reminders.create({ ...schedule, goalId: stored.id, title: stored.title, channel: 'goal' });
        } else if (reminder && (reminder.enabled || goal?.onDate)) {
          // Moving a one-day goal turns its reminder on again.
          await api.reminders.update(reminder.id, { enabled: false });
        }
      } catch (error) {
        Alert.alert('Goal saved, reminder not set', errorMessage(error));
      }
      finish(goal ? 'Goal updated' : 'Goal added');
      // Android can take a minute over its schedule, for example after a restart; the goal is saved without it.
      syncReminders({ prompt: remind }).then(
        ({ permitted }) => {
          if (remind && !permitted) {
            Alert.alert('Notifications are off', 'Allow notifications for Progress Graph in your phone’s settings to be reminded.');
          }
        },
        (error) => {
          if (remind) Alert.alert('Goal saved, reminder not set', errorMessage(error));
        },
      );
    });
  };

  /** Closes with the change already on screen, then writes it; puts it back if the write fails. */
  const applyNow = async (goalId: string, patch: GoalPatch, message: string, write: () => Promise<void>) => {
    const undo = applyLocally(goalId, patch);
    haptics.success();
    toast(message);
    onClose();
    try {
      await write();
      scheduleWidgetRefresh();
      onSaved();
    } catch (error) {
      undo();
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    }
  };

  const setArchived = (goalId: string, next: boolean) => {
    const archivedAt = next ? new Date().toISOString() : null;
    void applyNow(goalId, { archivedAt }, next ? 'Goal archived' : 'Goal restored', async () => {
      await api.goals.update(goalId, { archivedAt });
      if (next) {
        await Promise.all(reminders.filter((r) => r.enabled).map((r) => api.reminders.update(r.id, { enabled: false })));
        await syncReminders().catch(() => {});
      }
    });
  };

  const remove = (goalId: string) =>
    Alert.alert('Delete this goal?', goal?.onDate ? title : 'Its check-in history is deleted too. Archive it to keep the history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void applyNow(goalId, null, 'Goal deleted', async () => {
            await api.goals.remove(goalId);
            await setGoalRule(goalId, null).catch(() => {});
            await Promise.all(reminders.map((r) => api.reminders.remove(r.id))).catch(() => {});
            await syncReminders().catch(() => {});
          }),
      },
    ]);

  if (draft) {
    const parsed = parseRule(draft, cadence);
    const apply = () => {
      if (typeof parsed === 'string') return Alert.alert(parsed);
      setSelection(parsed);
      setDraft(null);
    };
    return (
      <Sheet
        visible
        title="Checks itself from"
        onClose={onClose}
        onBack={() => setDraft(null)}
        footer={<Button label="Apply" onPress={apply} />}
      >
        <AutoGoalPicker draft={draft} cadence={cadence} onChange={setDraft} />
      </Sheet>
    );
  }

  return (
    <Sheet
      visible
      title={goal ? 'Edit goal' : 'New goal'}
      onClose={onClose}
      footer={<Button label={goal ? 'Save changes' : 'Add goal'} onPress={save} loading={busy} />}
    >
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} placeholder="Deep work, 2 hours" />
      <View>
        <T variant="label">Repeat</T>
        <PillRow
          inset={0}
          // A goal with a history cannot shrink to one day.
          options={REPEATS.filter(({ value }) => value !== 'once' || !goal || goal.onDate)}
          value={repeat}
          onChange={setRepeat}
        />
        <T variant="caption">{repeatHint(repeat, rule?.days)}</T>
        {goal && !goal.onDate && repeat !== goal.cadence ? (
          <T variant="caption">Past check-ins were logged for the old cadence and won’t carry over.</T>
        ) : null}
      </View>
      {once ? <DayField value={day} onChange={setDay} today={today} /> : null}
      <Field label="Category" value={category} onChangeText={setCategory} maxLength={80} />
      <Field
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={2000}
        multiline
      />
      <View style={{ gap: 8 }}>
        <T variant="label">Priority</T>
        <SlideChoice label="Priority" options={PRIORITIES} value={priority} onChange={setPriority} />
        <T variant="caption">High goals count more toward your score.</T>
      </View>
      {collections.length > 0 ? (
        <View>
          <T variant="label">Collection</T>
          <PillRow
            inset={0}
            options={[
              { value: '', label: 'None' },
              ...collections.map((c) => ({ value: c.id, label: c.name, dot: collectionColor(c.color, colors) })),
            ]}
            value={collectionId ?? ''}
            onChange={(value) => setCollectionId(value || null)}
          />
        </View>
      ) : null}

      {archived || over ? null : (
        <>
          <AutoGoalRow rule={rule} onPress={() => setDraft(sourceDraft(rule))} />
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T variant="strong">Remind me</T>
              <T variant="caption">A notification on this phone</T>
            </View>
            <Toggle label="Remind me about this goal" value={remind} onChange={setRemind} />
          </Row>
          {!remind ? null : once ? (
            <View style={{ gap: 8 }}>
              <T variant="label">Time</T>
              <TimeWheelPicker value={time} onChange={setTime} />
            </View>
          ) : (
            <ScheduleFields time={time} onTimeChange={setTime} days={days} onDaysChange={setDays} />
          )}
        </>
      )}

      {goal ? (
        <Row style={{ gap: 12 }}>
          {goal.onDate ? null : (
            <Button
              style={{ flex: 1 }}
              variant="secondary"
              label={archived ? 'Restore' : 'Archive'}
              disabled={busy}
              onPress={() => setArchived(goal.id, !archived)}
            />
          )}
          <Button style={{ flex: 1 }} variant="danger" label="Delete" disabled={busy} onPress={() => remove(goal.id)} />
        </Row>
      ) : null}
    </Sheet>
  );
}
