/**
 * Mirrors the user's /api/reminders as native Android local notifications.
 * The server is the source of truth: every sync cancels the schedule and
 * rebuilds it, so edits made on the web are picked up too.
 */
import type { ReminderChannel } from '@progress-graph/core';
import * as Notifications from 'expo-notifications';

import { api, getToken } from './api';
import type { ServerReminder } from './api';

/** Tints the small icon and the notification header. */
const ACCENT = '#111111';

/** Android channels: what the user sees, and can mute separately, under the app's notification settings. */
const ANDROID_CHANNELS = {
  checkin: {
    name: 'Daily check-in',
    description: 'Goal and check-in reminders',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 100, 180],
  },
  hydration: {
    name: 'Hydration',
    description: 'Water reminders through the day',
    // Frequent and low-stakes, so they arrive quietly in the shade instead of over what you're doing.
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 120],
  },
  nutrition: {
    name: 'Meals & weigh-ins',
    description: 'Meal logging and weigh-in reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 120],
  },
} satisfies Record<string, Notifications.NotificationChannelInput>;

type AndroidChannelId = keyof typeof ANDROID_CHANNELS;

/** Older builds posted every reminder here; it is removed once the schedule moves to the channels above. */
const LEGACY_CHANNEL_ID = 'reminders';

const REMINDER_KINDS: Record<
  ReminderChannel,
  { channelId: AndroidChannelId; label: string; route: '/' | '/nutrition'; body: string }
> = {
  goal: {
    channelId: 'checkin',
    label: 'Goals',
    route: '/',
    body: 'Ten focused minutes is enough to keep the line climbing.',
  },
  checkin: {
    channelId: 'checkin',
    label: 'Check-in',
    route: '/',
    body: 'Mark what you got done today. It takes ten seconds and keeps your streak honest.',
  },
  nutrition: {
    channelId: 'nutrition',
    label: 'Nutrition',
    route: '/nutrition',
    body: 'Log your last meal while the portions are still fresh.',
  },
  water: {
    channelId: 'hydration',
    label: 'Hydration',
    route: '/nutrition',
    body: 'Drink a glass now, then tap to log it.',
  },
  weight: {
    channelId: 'nutrition',
    label: 'Weigh-in',
    route: '/nutrition',
    body: 'Same scale, same time. Log today’s weight to keep the trend clean.',
  },
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureChannels(): Promise<void> {
  // Android 13+ only offers the permission prompt once a channel exists.
  await Promise.all(
    Object.entries(ANDROID_CHANNELS).map(([id, channel]) => Notifications.setNotificationChannelAsync(id, channel)),
  );
}

export async function hasNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Shows the system prompt if Android still allows it. Returns whether notifications are allowed. */
export async function requestNotificationPermission(): Promise<boolean> {
  await ensureChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export function parseTime(timeOfDay: string): { hour: number; minute: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}

/** One daily trigger for "every day", otherwise one weekly trigger per chosen day. */
export function buildTriggers(reminder: ServerReminder): Notifications.NotificationTriggerInput[] {
  const time = parseTime(reminder.timeOfDay);
  if (!time) return [];
  const { channelId } = REMINDER_KINDS[reminder.channel] ?? REMINDER_KINDS.checkin;
  const days = [...new Set(reminder.daysOfWeek)].filter((day) => day >= 0 && day <= 6);
  if (days.length === 0 || days.length === 7) {
    return [{ type: Notifications.SchedulableTriggerInputTypes.DAILY, channelId, ...time }];
  }
  return days.map((day) => ({
    type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
    channelId,
    // Expo counts 1 = Sunday; the API counts 0 = Sunday.
    weekday: day + 1,
    ...time,
  }));
}

export interface SyncResult {
  permitted: boolean;
  scheduled: number;
}

// Syncs and cancellations run one at a time so they can't interleave and duplicate.
let queue: Promise<unknown> = Promise.resolve();
let generation = 0;

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}

export function syncReminders(options: { prompt?: boolean } = {}): Promise<SyncResult> {
  const startedAt = generation;
  return enqueue(async () => {
    if (!(await getToken())) return { permitted: false, scheduled: 0 };
    // Fetch before cancelling: an offline sync keeps the existing schedule.
    const { reminders } = await api.reminders.list();
    if (startedAt !== generation) return { permitted: false, scheduled: 0 };

    const enabled = reminders.filter((reminder) => reminder.enabled);
    await ensureChannels();
    const permitted =
      options.prompt && enabled.length > 0
        ? await requestNotificationPermission()
        : await hasNotificationPermission();

    await Notifications.cancelAllScheduledNotificationsAsync();
    // Nothing is scheduled on it any more.
    await Notifications.deleteNotificationChannelAsync(LEGACY_CHANNEL_ID);
    if (!permitted) return { permitted, scheduled: 0 };

    let scheduled = 0;
    for (const reminder of enabled) {
      // A channel added on the web after this build falls back to a check-in.
      const kind = REMINDER_KINDS[reminder.channel] ?? REMINDER_KINDS.checkin;
      for (const [index, trigger] of buildTriggers(reminder).entries()) {
        await Notifications.scheduleNotificationAsync({
          identifier: `pg-${reminder.id}-${index}`,
          content: {
            title: reminder.title,
            subtitle: kind.label,
            body: reminder.message || kind.body,
            color: ACCENT,
            data: { url: kind.route, reminderId: reminder.id },
          },
          trigger,
        });
        scheduled++;
      }
    }
    return { permitted, scheduled };
  });
}

export function cancelAllReminders(): Promise<void> {
  generation++;
  return enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
  });
}
