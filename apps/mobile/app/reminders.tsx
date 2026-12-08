import type { ReminderChannel } from '@progress-graph/core';
import { Redirect } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, Switch, View } from 'react-native';

import { ModalScreen } from '../src/components/ModalScreen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  Loading,
  PillRow,
  Row,
  Sheet,
  T,
} from '../src/components/ui';
import { ScheduleFields, describeSchedule } from '../src/features/ScheduleFields';
import { api, errorMessage } from '../src/lib/api';
import type { ServerReminder } from '../src/lib/api';
import { inSession, useAuth } from '../src/lib/auth';
import { todayKey } from '../src/lib/format';
import { haptics, toast } from '../src/lib/haptics';
import { useResource } from '../src/lib/hooks';
import { hasNotificationPermission, requestNotificationPermission, syncReminders } from '../src/lib/notifications';
import { parseTime } from '../src/lib/reminderPlan';
import { useTheme } from '../src/lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../src/lib/tokens';

const CHANNELS: ReadonlyArray<{ value: ReminderChannel; label: string; title: string }> = [
  { value: 'goal', label: 'Goal', title: 'Work on your goals' },
  { value: 'checkin', label: 'Check-in', title: 'Daily check-in' },
  { value: 'nutrition', label: 'Nutrition', title: 'Log your meals' },
  { value: 'water', label: 'Water', title: 'Drink water' },
  { value: 'weight', label: 'Weight', title: 'Weigh in' },
];

/** Reschedules native notifications after a change; a failure here keeps the saved reminder. */
async function reschedule(prompt: boolean): Promise<boolean> {
  try {
    return (await syncReminders({ prompt })).permitted;
  } catch (error) {
    toast(`Saved, but not scheduled: ${errorMessage(error)}`, { alert: true });
    return true;
  }
}

function ReminderEditor({
  reminder,
  canEmail,
  onClose,
  onSaved,
}: {
  reminder?: ServerReminder;
  /** Email goes out from the server, so offline mode has no email channel. */
  canEmail: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [channel, setChannel] = useState<ReminderChannel>(reminder?.channel ?? 'checkin');
  const [title, setTitle] = useState(reminder?.title ?? '');
  const [message, setMessage] = useState(reminder?.message ?? '');
  const [time, setTime] = useState(reminder?.timeOfDay ?? '21:00');
  const [days, setDays] = useState<number[]>(reminder?.daysOfWeek ?? []);
  const [dateKey, setDateKey] = useState<string | null>(reminder?.dateKey ?? null);
  const [email, setEmail] = useState(reminder?.email ?? false);
  const [busy, setBusy] = useState(false);
  // Save and delete hide the sheet so it slides out; `Sheet` calls `onClose` once it is gone.
  const [open, setOpen] = useState(true);
  const suggested = CHANNELS.find((c) => c.value === channel)!.title;
  const { colors, surfaces } = useTheme();

  const run = async (action: () => Promise<unknown>, prompt: boolean, done: string) => {
    setBusy(true);
    try {
      await action();
      const permitted = await reschedule(prompt);
      haptics.success();
      toast(prompt && !permitted ? 'Saved. Notifications are off.' : done);
      onSaved();
      setOpen(false);
    } catch (error) {
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const parsed = parseTime(time);
    if (!parsed) return Alert.alert('Check the time', 'Use 24-hour HH:MM, for example 21:00.');
    const now = new Date();
    // A one-time reminder that moved needs a time still ahead; an unchanged one keeps its state.
    const rescheduled = reminder?.dateKey !== dateKey || reminder?.timeOfDay !== time;
    const passed = dateKey === todayKey() && parsed.hour * 60 + parsed.minute <= now.getHours() * 60 + now.getMinutes();
    if (dateKey !== null && rescheduled && (dateKey < todayKey() || passed)) {
      return Alert.alert('Pick a later time', 'A one-time reminder needs a time that hasn’t passed yet.');
    }
    const body = {
      channel,
      title: title.trim() || suggested,
      message: message.trim() || null,
      timeOfDay: time,
      daysOfWeek: days,
      enabled: true,
      // Sent only when used, so a server from before email reminders still accepts the rest.
      ...(email || reminder?.email !== undefined ? { email } : {}),
      ...(dateKey !== null || reminder?.dateKey !== undefined ? { dateKey } : {}),
    };
    run(
      () => (reminder ? api.reminders.update(reminder.id, body) : api.reminders.create(body)),
      true,
      'Reminder saved',
    );
  };

  return (
    <Sheet
      visible={open}
      title={reminder ? 'Edit reminder' : 'New reminder'}
      onClose={onClose}
      footer={<Button label="Save reminder" onPress={save} loading={busy} />}
    >
      <View>
        <T variant="label">About</T>
        <PillRow options={CHANNELS} value={channel} onChange={setChannel} inset={0} />
      </View>
      <Field label="Title" value={title} onChangeText={setTitle} placeholder={suggested} maxLength={120} />
      <Field label="Message (optional)" value={message} onChangeText={setMessage} maxLength={2000} />
      <ScheduleFields
        time={time}
        onTimeChange={setTime}
        days={days}
        onDaysChange={setDays}
        once={{ dateKey, onDateKeyChange: setDateKey }}
      />
      {canEmail ? (
        <Row style={{ gap: SPACE.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="strong">Also email me</T>
            <T variant="caption">Sends the title and message to your account email at this time.</T>
          </View>
          <Switch
            accessibilityLabel="Also email me"
            value={email}
            onValueChange={(value) => {
              haptics.tap();
              setEmail(value);
            }}
            trackColor={{ true: surfaces.primary, false: colors.strong }}
            thumbColor={email ? colors.onPrimary : '#FFFFFF'}
          />
        </Row>
      ) : null}
      {reminder ? (
        <Button
          variant="danger"
          label="Delete reminder"
          disabled={busy}
          onPress={() =>
            Alert.alert('Delete this reminder?', reminder.title, [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => run(() => api.reminders.remove(reminder.id), false, 'Reminder deleted'),
              },
            ])
          }
        />
      ) : null}
    </Sheet>
  );
}

export default function Reminders() {
  const { status } = useAuth();
  const { colors, surfaces } = useTheme();
  const [editing, setEditing] = useState<{ reminder?: ServerReminder } | null>(null);
  const [permitted, setPermitted] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const reminders = useResource('reminders', () => api.reminders.list());
  const list = reminders.data?.reminders;

  const checkPermission = useCallback(() => {
    hasNotificationPermission().then(setPermitted).catch(() => setPermitted(null));
  }, []);

  useEffect(() => {
    checkPermission();
    // Coming back from Android settings may have changed the permission.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkPermission();
        syncReminders().catch(() => {});
      }
    });
    syncReminders().catch(() => {});
    return () => subscription.remove();
  }, [checkPermission]);

  if (!inSession(status)) return <Redirect href="/login" />;
  const canEmail = status === 'signedIn';

  const allow = async () => {
    if (await requestNotificationPermission()) {
      await reschedule(false);
      toast('Notifications on');
    } else {
      await Linking.openSettings();
    }
    checkPermission();
  };

  const sendTestEmail = async () => {
    haptics.tap();
    setTesting(true);
    try {
      const { to } = await api.reminders.testEmail();
      haptics.success();
      toast(`Test email sent to ${to}`);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t send the test email', errorMessage(error));
    } finally {
      setTesting(false);
    }
  };

  const toggle = async (reminder: ServerReminder, enabled: boolean) => {
    haptics.tap();
    const apply = (value: boolean) =>
      reminders.mutate((data) => ({
        reminders: data.reminders.map((r) => (r.id === reminder.id ? { ...r, enabled: value } : r)),
      }));
    apply(enabled);
    try {
      await api.reminders.update(reminder.id, { enabled });
      await reschedule(enabled);
      checkPermission();
    } catch (error) {
      apply(!enabled);
      toast(errorMessage(error), { alert: true });
    }
  };

  return (
    <>
      <ModalScreen
        title="Reminders"
        action={
          <Button
            small
            icon={Plus}
            label="New"
            onPress={() => {
              haptics.tap();
              setEditing({});
            }}
          />
        }
      >
        {permitted === false ? (
          <View style={{ marginHorizontal: GUTTER, marginTop: 16, marginBottom: 12, padding: SPACE.lg, gap: SPACE.sm, borderRadius: RADIUS.lg, borderWidth: HAIRLINE, borderColor: colors.hairline }}>
            <T variant="strong">Notifications are off</T>
            <T variant="label">Allow them so reminders can reach this phone.</T>
            <Button small label="Allow notifications" onPress={allow} />
          </View>
        ) : null}
        <ErrorBanner message={reminders.error} onRetry={reminders.reload} />
        {canEmail ? (
          <>
            <Row style={{ marginHorizontal: GUTTER, marginTop: 8, marginBottom: 8, gap: SPACE.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="strong">Email reminders</T>
                <T variant="label">Reminders with “Also email me” on arrive in your inbox, even with the app closed.</T>
              </View>
              <Button small variant="secondary" label="Send test email" loading={testing} onPress={sendTestEmail} />
            </Row>
            <Divider inset={GUTTER} />
          </>
        ) : null}
        {!list ? (
          reminders.error ? null : (
            <Loading />
          )
        ) : list.length === 0 ? (
          <EmptyState text="No reminders yet. Add a nudge for check-ins, water or your weigh-in." />
        ) : (
          list.map((reminder) => (
            <View key={reminder.id}>
              <Row style={{ paddingRight: GUTTER }}>
                {/* Padding instead of a row gap, so the strip beside the switch still opens the editor. */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${reminder.title}`}
                  onPress={() => {
                    haptics.tap();
                    setEditing({ reminder });
                  }}
                  style={({ pressed }) => [
                    { flex: 1, paddingLeft: GUTTER, paddingRight: 12, paddingVertical: 16, gap: 2 },
                    pressed && { backgroundColor: surfaces.sunken },
                  ]}
                >
                  <T variant="title" muted={!reminder.enabled}>
                    {reminder.timeOfDay}
                  </T>
                  <T variant="strong" muted={!reminder.enabled}>
                    {reminder.title}
                  </T>
                  <T variant="caption">
                    {`${CHANNELS.find((c) => c.value === reminder.channel)?.label ?? reminder.channel} · ${describeSchedule(reminder)}${canEmail && reminder.email ? ' · Email' : ''}`}
                  </T>
                </Pressable>
                <Switch
                  accessibilityLabel={`${reminder.title} enabled`}
                  value={reminder.enabled}
                  onValueChange={(value) => toggle(reminder, value)}
                  trackColor={{ true: surfaces.primary, false: colors.strong }}
                  thumbColor={reminder.enabled ? colors.onPrimary : '#FFFFFF'}
                />
              </Row>
              <Divider inset={GUTTER} />
            </View>
          ))
        )}
      </ModalScreen>
      {editing ? (
        <ReminderEditor
          key={editing.reminder?.id ?? 'new'}
          reminder={editing.reminder}
          canEmail={canEmail}
          onClose={() => setEditing(null)}
          onSaved={reminders.reload}
        />
      ) : null}
    </>
  );
}
