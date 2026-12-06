import type { Cadence, Collection } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';

import { Button, Field, PillRow, Row, Segmented, Sheet, T } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import type { ServerGoal, ServerReminder } from '../lib/api';
import { todayKey } from '../lib/format';
import type { GoalPatch } from '../lib/goalList';
import { haptics, toast } from '../lib/haptics';
import { syncReminders } from '../lib/notifications';
import { parseTime } from '../lib/reminderPlan';
import { useTheme } from '../lib/theme';
import { RADIUS } from '../lib/tokens';
import { scheduleWidgetRefresh } from '../widgets/refreshWidgets';
import { collectionColor } from './collections/shared';
import { ScheduleFields } from './ScheduleFields';

const CADENCES = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
] as const;

function WeightPicker({ value, onChange }: { value: number; onChange: (weight: number) => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <T variant="label">{`Weight ${value} of 10. Heavier goals move the index more.`}</T>
      {[0, 5].map((offset) => (
        <Row key={offset} style={{ gap: 8 }}>
          {[1, 2, 3, 4, 5].map((n) => {
            const weight = n + offset;
            const selected = weight === value;
            return (
              <Pressable
                key={weight}
                accessibilityRole="radio"
                accessibilityLabel={`Weight ${weight}`}
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  haptics.select();
                  onChange(weight);
                }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: RADIUS.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selected ? surfaces.primary : surfaces.sunken,
                }}
              >
                <T variant="strong" color={selected ? colors.onPrimary : colors.ink}>
                  {weight}
                </T>
              </Pressable>
            );
          })}
        </Row>
      ))}
    </View>
  );
}

/**
 * Create or edit a goal and its optional reminder. Mount it only while open so
 * the form starts from the goal passed in.
 */
export function GoalEditor({
  goal,
  reminders,
  defaultCadence,
  defaultCollectionId,
  onClose,
  onSaved,
  applyLocally,
}: {
  goal?: ServerGoal;
  /** Reminders linked to this goal. */
  reminders: ServerReminder[];
  defaultCadence: Cadence;
  /** Preselected for a new goal. */
  defaultCollectionId?: string;
  onClose: () => void;
  onSaved: () => void;
  /** Shows an archive, restore or delete at once. Returns how to undo it if the server refuses. */
  applyLocally: (goalId: string, patch: GoalPatch) => () => void;
}) {
  const { colors, surfaces } = useTheme();
  const reminder = reminders[0];
  const [title, setTitle] = useState(goal?.title ?? '');
  const [category, setCategory] = useState(goal?.category ?? 'General');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [cadence, setCadence] = useState<Cadence>(goal?.cadence ?? defaultCadence);
  const [weight, setWeight] = useState(goal?.weight ?? 5);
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
  const archived = Boolean(goal?.archivedAt);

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
    if (remind && !parseTime(time)) return Alert.alert('Check the time', 'Use 24-hour HH:MM, for example 08:30.');
    run(async () => {
      // Sent only when it changes anything, so an older server still accepts the goal.
      const moved = collectionId !== (goal?.collectionId ?? null);
      const fields = {
        title: title.trim(),
        category: category.trim() || 'General',
        cadence,
        weight,
        ...(moved ? { collectionId } : {}),
      };
      const { goal: stored } = goal
        ? await api.goals.update(goal.id, { ...fields, description: description.trim() || null })
        : await api.goals.create({ ...fields, description: description.trim() || undefined });

      // The goal is saved from here on; a reminder failure must not invite a duplicate.
      try {
        const schedule = { timeOfDay: time, daysOfWeek: days, enabled: true };
        if (remind && reminder) {
          const renamed = reminder.title === goal?.title ? { title: stored.title } : {};
          await api.reminders.update(reminder.id, { ...schedule, ...renamed });
        } else if (remind) {
          await api.reminders.create({ ...schedule, goalId: stored.id, title: stored.title, channel: 'goal' });
        } else if (reminder?.enabled) {
          await api.reminders.update(reminder.id, { enabled: false });
        }
        const result = await syncReminders({ prompt: remind });
        if (remind && !result.permitted) {
          Alert.alert('Notifications are off', 'Allow notifications for Progress Graph in your phone’s settings to be reminded.');
        }
      } catch (error) {
        Alert.alert('Goal saved, reminder not set', errorMessage(error));
      }
      finish(goal ? 'Goal updated' : 'Goal added');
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
    Alert.alert('Delete this goal?', 'Its check-in history is deleted too. Archive it to keep the history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void applyNow(goalId, null, 'Goal deleted', async () => {
            await api.goals.remove(goalId);
            await Promise.all(reminders.map((r) => api.reminders.remove(r.id))).catch(() => {});
            await syncReminders().catch(() => {});
          }),
      },
    ]);

  return (
    <Sheet
      visible
      title={goal ? 'Edit goal' : 'New goal'}
      onClose={onClose}
      footer={<Button label={goal ? 'Save changes' : 'Add goal'} onPress={save} loading={busy} />}
    >
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} placeholder="Deep work, 2 hours" />
      <Field label="Category" value={category} onChangeText={setCategory} maxLength={80} />
      <Field
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={2000}
        multiline
      />
      <View style={{ gap: 8 }}>
        <T variant="label">Cadence</T>
        <Segmented options={CADENCES} value={cadence} onChange={setCadence} />
        {goal && cadence !== goal.cadence ? (
          <T variant="caption">Past check-ins were logged for the old cadence and won’t carry over.</T>
        ) : null}
      </View>
      <WeightPicker value={weight} onChange={setWeight} />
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

      {archived ? null : (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T variant="strong">Remind me</T>
              <T variant="caption">A notification on this phone</T>
            </View>
            <Switch
              accessibilityLabel="Remind me about this goal"
              value={remind}
              onValueChange={setRemind}
              trackColor={{ true: surfaces.primary, false: colors.strong }}
              thumbColor={remind ? colors.onPrimary : '#FFFFFF'}
            />
          </Row>
          {remind ? <ScheduleFields time={time} onTimeChange={setTime} days={days} onDaysChange={setDays} /> : null}
        </>
      )}

      {goal ? (
        <Row style={{ gap: 12 }}>
          <Button
            style={{ flex: 1 }}
            variant="secondary"
            label={archived ? 'Restore' : 'Archive'}
            disabled={busy}
            onPress={() => setArchived(goal.id, !archived)}
          />
          <Button style={{ flex: 1 }} variant="danger" label="Delete" disabled={busy} onPress={() => remove(goal.id)} />
        </Row>
      ) : null}
    </Sheet>
  );
}
