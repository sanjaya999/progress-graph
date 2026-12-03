/**
 * Mirrors the user's /api/reminders as native Android local notifications.
 * The server is the source of truth: every sync cancels the schedule and
 * rebuilds it, so edits made on the web are picked up too.
 */
import type { ReminderChannel } from '@progress-graph/core';
import * as Notifications from 'expo-notifications';

import { api, getToken } from './api';
import type { ServerReminder } from './api';

export const ANDROID_CHANNEL_ID = 'reminders';

const ROUTES: Record<ReminderChannel, string> = {
  goal: '/',
  checkin: '/',
  nutrition: '/nutrition',
  water: '/nutrition',
  weight: '/nutrition',
};

const DEFAULT_BODIES: Record<ReminderChannel, string> = {
  goal: 'Log your progress while it’s fresh.',
  checkin: 'Take a minute to check in on today’s goals.',
  nutrition: 'Log what you’ve eaten.',
  water: 'Time for a glass of water.',
  weight: 'Time for your weigh-in.',
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureChannel(): Promise<void> {
  // Android 13+ only offers the permission prompt once a channel exists.
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Reminders',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
  });
}

export async function hasNotificationPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Shows the system prompt if Android still allows it. Returns whether notifications are allowed. */
export async function requestNotificationPermission(): Promise<boolean> {
  await ensureChannel();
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
  const days = [...new Set(reminder.daysOfWeek)].filter((day) => day >= 0 && day <= 6);
  if (days.length === 0 || days.length === 7) {
    return [{ type: Notifications.SchedulableTriggerInputTypes.DAILY, channelId: ANDROID_CHANNEL_ID, ...time }];
  }
  return days.map((day) => ({
    type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
    channelId: ANDROID_CHANNEL_ID,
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
    await ensureChannel();
    const permitted =
      options.prompt && enabled.length > 0
        ? await requestNotificationPermission()
        : await hasNotificationPermission();

    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!permitted) return { permitted, scheduled: 0 };

    let scheduled = 0;
    for (const reminder of enabled) {
      for (const [index, trigger] of buildTriggers(reminder).entries()) {
        await Notifications.scheduleNotificationAsync({
          identifier: `pg-${reminder.id}-${index}`,
          content: {
            title: reminder.title,
            body: reminder.message || DEFAULT_BODIES[reminder.channel],
            data: { url: ROUTES[reminder.channel] ?? '/', reminderId: reminder.id },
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
