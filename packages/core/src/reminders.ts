import { addDays } from './periods';
import type { Reminder } from './types';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A repeating reminder found more than this late is skipped, so a 07:00 reminder never lands at 23:00. */
export const REPEATING_CATCH_UP_MS = 6 * HOUR_MS;
/** A one-off reminder still goes out this long after its time, so a missed run does not lose it. */
export const ONE_OFF_CATCH_UP_MS = DAY_MS;

const IANA_ZONE_SHAPE = /^(?:UTC|GMT|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/;

/** True for a time zone this runtime's Intl accepts (aliases such as Asia/Calcutta included). */
export function isTimeZone(zone: string): boolean {
  if (zone.length > 64 || !IANA_ZONE_SHAPE.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string) {
  let format = formatters.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(zone, format);
  }
  return format;
}

interface WallClock { dateKey: string; minutes: number }

function wallClockParts(instant: number, zone: string) {
  const parts: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(new Date(instant))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
}

function wallClock(instant: number, zone: string): WallClock {
  const { year, month, day, hour, minute } = wallClockParts(instant, zone);
  const dateKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { dateKey, minutes: hour * 60 + minute };
}

/** Milliseconds the zone's wall clock runs ahead of UTC at this instant. */
function zoneOffset(instant: number, zone: string) {
  const { year, month, day, hour, minute, second } = wallClockParts(instant, zone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(instant / 1000) * 1000;
}

function minutesOf(timeOfDay: string) {
  return Number(timeOfDay.slice(0, 2)) * 60 + Number(timeOfDay.slice(3, 5));
}

/** The local calendar date in `zone` at this instant, as YYYY-MM-DD. */
export function zonedDateKey(instant: Date, zone: string): string {
  return wallClock(instant.getTime(), zone).dateKey;
}

/**
 * The instant a zone's wall clock reads `timeOfDay` on `dateKey`. A time the clock
 * skips (spring forward) moves later by the gap, and a time it shows twice (fall
 * back) takes the first, the same as Temporal's "compatible" choice.
 */
export function zonedInstant(dateKey: string, timeOfDay: string, zone: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const asUtc = Date.UTC(year, month - 1, day) + minutesOf(timeOfDay) * MINUTE_MS;
  const candidates = [...new Set([zoneOffset(asUtc - DAY_MS, zone), zoneOffset(asUtc + DAY_MS, zone)])]
    .map((offset) => asUtc - offset);
  const exact = candidates.filter((instant) => {
    const clock = wallClock(instant, zone);
    return clock.dateKey === dateKey && clock.minutes === minutesOf(timeOfDay);
  });
  return new Date(exact.length > 0 ? Math.min(...exact) : Math.max(...candidates));
}

/** Weekday 0 (Sunday) through 6 of a date key. */
export function weekdayOf(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Whether a reminder fires on this local date: its one date, or its weekdays (empty = every day). */
export function reminderOccursOn(reminder: Pick<Reminder, 'daysOfWeek' | 'dateKey'>, dateKey: string): boolean {
  if (reminder.dateKey) return reminder.dateKey === dateKey;
  return reminder.daysOfWeek.length === 0 || reminder.daysOfWeek.includes(weekdayOf(dateKey));
}

export interface EmailReminderState extends Pick<Reminder, 'timeOfDay' | 'daysOfWeek' | 'dateKey'> {
  email: boolean;
  enabled: boolean;
  lastEmailedAt: Date | null;
  createdAt?: Date | null;
}

export interface DueReminder<T> {
  reminder: T;
  /** The occurrence being sent. A reminder last emailed before this instant has not been sent for it. */
  dueAt: Date;
}

/**
 * The enabled email reminders that should go out now in the user's zone.
 *
 * Each reminder has at most one live occurrence: a one-off's date and time, or a
 * repeating reminder's most recent scheduled time today or yesterday (so 23:58
 * still sends when the next run lands after midnight). It is due when that time
 * has passed, it is within the catch-up window, it came after the reminder was
 * created, and the reminder has not been emailed since.
 */
export function dueReminders<T extends EmailReminderState>(reminders: readonly T[], nowUtc: Date, timeZone: string): DueReminder<T>[] {
  const now = nowUtc.getTime();
  const today = zonedDateKey(nowUtc, timeZone);
  const due: DueReminder<T>[] = [];
  for (const reminder of reminders) {
    if (!reminder.email || !reminder.enabled) continue;
    const window = reminder.dateKey ? ONE_OFF_CATCH_UP_MS : REPEATING_CATCH_UP_MS;
    const dates = reminder.dateKey ? [reminder.dateKey] : [today, addDays(today, -1)];
    const occurrence = dates
      .filter((dateKey) => reminderOccursOn(reminder, dateKey))
      .map((dateKey) => zonedInstant(dateKey, reminder.timeOfDay, timeZone).getTime())
      .find((instant) => instant <= now);
    if (occurrence === undefined || now - occurrence > window) continue;
    if (reminder.createdAt && reminder.createdAt.getTime() > occurrence) continue;
    if (reminder.lastEmailedAt && reminder.lastEmailedAt.getTime() >= occurrence) continue;
    due.push({ reminder, dueAt: new Date(occurrence) });
  }
  return due;
}
