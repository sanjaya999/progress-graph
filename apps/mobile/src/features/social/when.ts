/**
 * Times and dates in chats: 12-hour clock, no Intl (Hermes ships without it on some phones). A date
 * that is none gives no text.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isDate = (date: Date) => !Number.isNaN(date.getTime());
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
/** Rounded, so a day of 23 or 25 hours still counts as one. */
const daysBetween = (from: Date, to: Date) => Math.round((midnight(to) - midnight(from)) / 86_400_000);

/** "9:04 PM" */
export function clockTime(value: string | number | Date): string {
  const date = new Date(value);
  if (!isDate(date)) return '';
  const hours = date.getHours();
  return `${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

const calendarDate = (date: Date, now: Date) =>
  `${MONTHS[date.getMonth()]} ${date.getDate()}${date.getFullYear() === now.getFullYear() ? '' : `, ${date.getFullYear()}`}`;

/** The line between two days of a chat: "Today", "Yesterday", "Monday", "Dec 3". */
export function dayLabel(value: string | number | Date, now: Date = new Date()): string {
  const date = new Date(value);
  if (!isDate(date)) return '';
  const days = daysBetween(date, now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days < 7 ? WEEKDAYS[date.getDay()] : calendarDate(date, now);
}

/** The time in the list of chats: the clock today, then the day. */
export function listTime(value: string, now: Date = new Date()): string {
  const days = daysBetween(new Date(value), now);
  if (days <= 0) return clockTime(value);
  return days > 1 && days < 7 ? dayLabel(value, now).slice(0, 3) : dayLabel(value, now);
}

/** "0:07", "4:32" */
export function duration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds) || 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Noon, so no clock change moves a date key to the day before. */
const dateOf = (key: string) => new Date(`${key}T12:00:00`);

/** "Mon, Dec 14" */
export function keyDay(key: string): string {
  const date = dateOf(key);
  if (!isDate(date)) return '';
  return `${WEEKDAYS[date.getDay()].slice(0, 3)}, ${keyDate(key)}`;
}

/** "Dec 14" */
export function keyDate(key: string): string {
  const date = dateOf(key);
  if (!isDate(date)) return '';
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/** "M" */
export const keyLetter = (key: string) => (WEEKDAYS[dateOf(key).getDay()] ?? '').slice(0, 1);
