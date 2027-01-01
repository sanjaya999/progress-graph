import { addDays, formatDateKey, getIsoWeekKey, getPeriodStartDateKey, parseDateKey } from '@progress-graph/core';

const FULL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The device's civil date. The API defaults to UTC, so every call passes this. */
export function todayKey(): string {
  return formatDateKey(new Date());
}

export function shortDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

export function longDate(dateKey: string): string {
  const date = parseDateKey(dateKey);
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/** "Thursday, Dec 3" */
export function fullDate(dateKey: string): string {
  return `${FULL_WEEKDAYS[parseDateKey(dateKey).getDay()]}, ${shortDate(dateKey)}`;
}

export function weekdayShort(dateKey: string): string {
  return WEEKDAYS[parseDateKey(dateKey).getDay()];
}

/** "Dec 3", with the year when it isn't this one. */
export function dateLabel(dateKey: string, today: string): string {
  const year = dateKey.slice(0, 4);
  return year === today.slice(0, 4) ? shortDate(dateKey) : `${shortDate(dateKey)}, ${year}`;
}

/** "Thu, Dec 3", with the year when it isn't this one. */
export function longDateLabel(dateKey: string, today: string): string {
  const year = dateKey.slice(0, 4);
  return year === today.slice(0, 4) ? longDate(dateKey) : `${longDate(dateKey)}, ${year}`;
}

/** "9:00 PM" for "21:00". */
export function timeLabel(timeOfDay: string): string {
  const [hour, minute] = timeOfDay.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The Monday of the ISO week containing the date. */
export function weekStart(dateKey: string): string {
  return getPeriodStartDateKey(getIsoWeekKey(dateKey), 'weekly');
}

/** "Nov 30 – Dec 6" for the Mon–Sun week containing the date. */
export function weekLabel(dateKey: string, today: string): string {
  const monday = weekStart(dateKey);
  return `${shortDate(monday)} – ${dateLabel(addDays(monday, 6), today)}`;
}

export function weekdayInitial(dateKey: string): string {
  return WEEKDAYS[parseDateKey(dateKey).getDay()][0];
}

export { TREND_LABEL, formatAmount, formatNumber, signedDelta, trendOf } from './numbers';

export function parsePositive(input: string): number | null {
  const value = Number(input.trim().replace(',', '.'));
  return input.trim() && Number.isFinite(value) && value > 0 ? value : null;
}

export function parseNonNegative(input: string): number | null {
  if (!input.trim()) return 0;
  const value = Number(input.trim().replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
