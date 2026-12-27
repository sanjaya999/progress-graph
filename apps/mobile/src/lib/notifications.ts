/**
 * Mirrors the user's /api/reminders as native Android local notifications.
 * The server (or, offline, the store on this phone) is the source of truth: every sync cancels the schedule and
 * rebuilds it from the reminders and today's check-ins, so edits made on the
 * web are picked up too.
 *
 * Messages and calls post here as well, at once and on channels of their own. They are never part
 * of the schedule, so rebuilding or cancelling it leaves them alone.
 */
import { getPeriodEndDateKey, getPeriodKeyForCadence } from '@progress-graph/core';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { ApiError, api, getSessionKey } from './api';
import { todayKey } from './format';
import { planReminders } from './reminderPlan';
import type { AndroidChannelId, GoalState } from './reminderPlan';
import { callNoticeId, isSocialNotice, noticeId } from './social/notice';
import type { MessageNotice } from './social/notice';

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
} satisfies Record<AndroidChannelId, Notifications.NotificationChannelInput>;

const SOCIAL_CHANNELS = {
  devices: {
    name: 'Device approvals',
    description: 'Requests to open messages on another device',
    importance: Notifications.AndroidImportance.HIGH,
  },
  messages: {
    name: 'Messages',
    description: 'New messages from friends and groups',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180, 100, 180],
  },
  calls: {
    name: 'Calls',
    description: 'Incoming calls',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 700, 500, 700, 500, 700],
  },
} satisfies Record<string, Notifications.NotificationChannelInput>;

/** Older builds posted every reminder here; it is removed once the schedule moves to the channels above. */
const LEGACY_CHANNEL_ID = 'reminders';

Notifications.setNotificationHandler({
  handleNotification: async ({ request: { content, trigger } }) => {
    // A push for a message or call says nothing itself; on screen the socket already brought it.
    const isEmptyPush = trigger !== null && 'type' in trigger && trigger.type === 'push' && !content.title && !content.body;
    return { shouldShowAlert: !isEmptyPush, shouldPlaySound: !isEmptyPush, shouldSetBadge: false };
  },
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

/** Open tasks that a one-off reminder may name. A server from before tasks has none. */
async function openTaskIds(): Promise<ReadonlySet<string>> {
  const { tasks } = await api.tasks.list().catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) return { tasks: [] };
    throw error;
  });
  return new Set(tasks.filter((task) => !task.doneAt).map((task) => task.id));
}

export function syncReminders(options: { prompt?: boolean } = {}): Promise<SyncResult> {
  const startedAt = generation;
  return enqueue(async () => {
    if (!(await getSessionKey())) return { permitted: false, scheduled: 0 };
    // Fetch before cancelling: an offline sync keeps the existing schedule.
    const today = todayKey();
    const [{ reminders }, { goals, checkIns = [] }] = await Promise.all([
      api.reminders.list(),
      api.goals.list({ dateKey: today }),
    ]);
    const enabled = reminders.filter((reminder) => reminder.enabled);
    const ofTask = enabled.some(({ goalId, dateKey }) => goalId && dateKey && !goals.some((goal) => goal.id === goalId));
    const taskIds = ofTask ? await openTaskIds() : undefined;
    if (startedAt !== generation) return { permitted: false, scheduled: 0 };

    await ensureChannels();
    const permitted =
      options.prompt && enabled.length > 0
        ? await requestNotificationPermission()
        : await hasNotificationPermission();

    await Notifications.cancelAllScheduledNotificationsAsync();
    // Nothing is scheduled on it any more.
    await Notifications.deleteNotificationChannelAsync(LEGACY_CHANNEL_ID);
    if (!permitted) return { permitted, scheduled: 0 };

    const goalStates: GoalState[] = goals.map((goal) => {
      const periodKey = getPeriodKeyForCadence(today, goal.cadence);
      return {
        id: goal.id,
        title: goal.title,
        cadence: goal.cadence,
        status: checkIns.find((row) => row.goalId === goal.id && row.periodKey === periodKey)?.status,
        periodEnd: getPeriodEndDateKey(today, goal.cadence),
      };
    });
    const planned = planReminders({ reminders: enabled, goals: goalStates, taskIds, now: new Date() });
    for (const { identifier, date, channelId, data, ...content } of planned) {
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: { ...content, color: ACCENT, data },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId },
      });
    }
    return { permitted, scheduled: planned.length };
  });
}

/** Silences a task that was just ticked, moved or deleted, before the server hears of it. */
export function cancelTaskReminder(taskId: string): Promise<void> {
  return enqueue(async () => {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(scheduled
      .filter(({ content }) => content.data?.taskId === taskId)
      .map(({ identifier }) => Notifications.cancelScheduledNotificationAsync(identifier)));
  });
}

export function cancelAllReminders(): Promise<void> {
  generation++;
  return enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await dismissWhere((identifier) => !isSocialNotice(identifier));
  });
}

async function dismissWhere(matches: (identifier: string) => boolean): Promise<void> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  const identifiers = shown.map(({ request }) => request.identifier).filter(matches);
  await Promise.all(identifiers.map((identifier) => Notifications.dismissNotificationAsync(identifier)));
}

// ---------------------------------------------------------------------------
// Messages and calls
// ---------------------------------------------------------------------------

async function ensureSocialChannels(): Promise<void> {
  await Promise.all(
    Object.entries(SOCIAL_CHANNELS).map(([id, channel]) => Notifications.setNotificationChannelAsync(id, channel)),
  );
}

/** Makes the channels, and asks for permission if the phone never has. */
export async function prepareSocialNotifications(): Promise<void> {
  await ensureSocialChannels();
  const { status } = await Notifications.getPermissionsAsync();
  if (status === Notifications.PermissionStatus.UNDETERMINED) await Notifications.requestPermissionsAsync();
}

async function postNow(
  channelId: keyof typeof SOCIAL_CHANNELS,
  identifier: string,
  content: { title: string; body: string; conversationId: string },
): Promise<void> {
  if (!(await hasNotificationPermission())) return;
  await ensureSocialChannels();
  const { title, body, conversationId } = content;
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, color: ACCENT, sound: true, data: { url: `/chat/${conversationId}` } },
    trigger: Platform.OS === 'android' ? { channelId } : null,
  });
}

/** One per chat: a newer one takes its place. */
export const postMessageNotice = ({ conversationId, title, body }: MessageNotice) =>
  postNow('messages', noticeId(conversationId), { title, body, conversationId });

export const postCallNotice = (call: { conversationId: string; callId: string; title: string; video: boolean }) =>
  postNow('calls', callNoticeId(call.callId), {
    title: call.title,
    body: call.video ? 'Incoming video call' : 'Incoming call',
    conversationId: call.conversationId,
  });

export const dismissNotice = (identifier: string): Promise<void> =>
  Notifications.dismissNotificationAsync(identifier).catch(() => {});

export const clearSocialNotices = () => dismissWhere(isSocialNotice);

export async function postLinkNotice() {
  if (!(await hasNotificationPermission())) return;
  await ensureSocialChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: 'device-link',
    content: { title: 'New device wants to open your messages', sound: true, data: { url: '/device-link' } },
    trigger: Platform.OS === 'android' ? { channelId: 'devices' } : null,
  });
}
