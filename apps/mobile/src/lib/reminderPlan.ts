/**
 * Turns the user's reminders into one-shot notifications for the next few
 * days. Each occurrence is decided on its own, so a goal you already finished
 * stays quiet and one you haven't says so. Nothing here touches React Native.
 */
import type { Cadence, RecordedCheckInStatus, ReminderChannel } from '@progress-graph/core';

import type { ServerReminder } from './api';
import { timeLabel } from './numbers.ts';

/**
 * Days ahead to schedule. Every sync rebuilds the window, and an install that
 * stops syncing (a second copy of the app, say) falls silent after this.
 */
export const HORIZON_DAYS = 14;

/** Android refuses more than 500 alarms per app. */
const MAX_SCHEDULED = 400;

export type AndroidChannelId = 'checkin' | 'hydration' | 'nutrition';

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

const PERIOD_WORD: Record<Cadence, string> = { daily: 'today', weekly: 'this week', monthly: 'this month' };

/** An active goal as of today, or a one-day goal of any day. */
export interface GoalState {
  id: string;
  title: string;
  cadence: Cadence;
  /** The check-in for the period that contains today, if any. */
  status?: RecordedCheckInStatus;
  /** Last date of that period. Later dates start a fresh period with nothing logged. */
  periodEnd: string;
  /** The only day of a one-day goal. */
  onDate?: string | null;
}

export interface PlannedNotification {
  identifier: string;
  date: Date;
  channelId: AndroidChannelId;
  title: string;
  subtitle: string;
  body: string;
  data: { url: string; reminderId: string };
}

export function parseTime(timeOfDay: string): { hour: number; minute: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}

function dateKeyOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function statusOn(goal: GoalState, dateKey: string): RecordedCheckInStatus | undefined {
  return dateKey <= goal.periodEnd ? goal.status : undefined;
}

function openSummary(open: readonly GoalState[]): string {
  const [first, second] = open;
  const names =
    open.length === 1
      ? `${first.title} is`
      : open.length === 2
        ? `${first.title} and ${second.title} are`
        : `${first.title}, ${second.title} and ${open.length - 2} more are`;
  return `${names} still open. Mark what you got done.`;
}

/** What one occurrence says, or null when there is nothing left to remind about. */
function contentFor(
  reminder: ServerReminder,
  dateKey: string,
  goals: readonly GoalState[],
): Pick<PlannedNotification, 'subtitle' | 'body'> | null {
  const kind = REMINDER_KINDS[reminder.channel] ?? REMINDER_KINDS.checkin;
  const message = reminder.message?.trim();

  if (reminder.channel === 'goal' && reminder.goalId) {
    const goal = goals.find((candidate) => candidate.id === reminder.goalId);
    // Deleted, archived, or for another day.
    if (!goal || (goal.onDate && goal.onDate !== dateKey)) return null;
    const status = statusOn(goal, dateKey);
    if (status === 'done') return null;
    const period = PERIOD_WORD[goal.cadence];
    return status === 'semi_done'
      ? { subtitle: 'Halfway there', body: message || `Semi-done ${period}. Finish it to keep the line climbing.` }
      : { subtitle: 'Not done yet', body: message || `You haven’t done this ${period}. ${kind.body}` };
  }

  const due = goals.filter((goal) => !goal.onDate || goal.onDate === dateKey);
  if (reminder.channel === 'checkin' && due.length > 0) {
    const open = due.filter((goal) => !statusOn(goal, dateKey));
    if (open.length === 0) return null;
    return { subtitle: kind.label, body: message || openSummary(open) };
  }

  return { subtitle: kind.label, body: message || kind.body };
}

/** A one-off occurs on its date only. No weekdays, or none valid, means every day. */
function occursOn(reminder: Pick<ServerReminder, 'dateKey' | 'daysOfWeek'>, dateKey: string, weekday: number): boolean {
  if (reminder.dateKey) return dateKey === reminder.dateKey;
  const weekdays = reminder.daysOfWeek.filter((day) => day >= 0 && day <= 6);
  return weekdays.length === 0 || weekdays.includes(weekday);
}

/** When each goal first reminds on `date`, such as "9:00 PM". */
export function goalTimes(reminders: readonly ServerReminder[], date: Date): Map<string, string> {
  const earliest = new Map<string, string>();
  for (const { goalId, enabled, timeOfDay, ...when } of reminders) {
    if (!goalId || !enabled || !parseTime(timeOfDay) || !occursOn(when, dateKeyOf(date), date.getDay())) continue;
    const found = earliest.get(goalId);
    // "HH:MM" sorts by time.
    if (found === undefined || timeOfDay < found) earliest.set(goalId, timeOfDay);
  }
  return new Map([...earliest].map(([goalId, time]) => [goalId, timeLabel(time)]));
}

export function planReminders({
  reminders,
  goals,
  now,
  days = HORIZON_DAYS,
}: {
  reminders: readonly ServerReminder[];
  goals: readonly GoalState[];
  now: Date;
  days?: number;
}): PlannedNotification[] {
  const planned: PlannedNotification[] = [];
  for (const reminder of reminders) {
    const time = parseTime(reminder.timeOfDay);
    if (!reminder.enabled || !time) continue;
    const kind = REMINDER_KINDS[reminder.channel] ?? REMINDER_KINDS.checkin;

    for (let offset = 0; offset < days; offset++) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, time.hour, time.minute);
      if (date <= now) continue;
      const dateKey = dateKeyOf(date);
      if (!occursOn(reminder, dateKey, date.getDay())) continue;
      const content = contentFor(reminder, dateKey, goals);
      if (!content) continue;
      planned.push({
        identifier: `pg-${reminder.id}-${dateKey}`,
        date,
        channelId: kind.channelId,
        title: reminder.title,
        ...content,
        data: { url: kind.route, reminderId: reminder.id },
      });
    }
  }
  return planned.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, MAX_SCHEDULED);
}
