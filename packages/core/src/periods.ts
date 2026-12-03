import type { Cadence } from './types';

const DAY_MS = 86_400_000;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function keyFromParts(year: number, month: number, day: number): string {
  if (!Number.isInteger(year) || year < 0 || year > 9999) {
    throw new RangeError('Date keys require a year from 0000 through 9999');
  }
  return [
    String(year).padStart(4, '0'),
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

function calendarDate(year: number, month: number, day: number): Date {
  // UTC is only a calendar arithmetic space here. Date keys have no time zone.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function calendarKey(date: Date): string {
  return keyFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function readDateKey(key: string): Date {
  const match = DATE_KEY_PATTERN.exec(key);
  if (match) {
    const date = calendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (calendarKey(date) === key) return date;
  }
  throw new RangeError(`Invalid date key: ${key}`);
}

/** Format the local calendar date represented by a Date. */
export function formatDateKey(date: Date): string {
  return keyFromParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Parse a date key as local midnight for date pickers and other UI consumers. */
export function parseDateKey(key: string): Date {
  const date = readDateKey(key);
  const localDate = new Date(0);
  localDate.setFullYear(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  localDate.setHours(0, 0, 0, 0);
  return localDate;
}

export function addDays(dateKey: string, days: number): string {
  if (!Number.isSafeInteger(days)) throw new RangeError('Days must be an integer');
  const date = readDateKey(dateKey);
  date.setUTCDate(date.getUTCDate() + days);
  return calendarKey(date);
}

/** Shift by calendar months, clamping the day to the target month's last day. */
export function addMonths(dateKey: string, months: number): string {
  if (!Number.isSafeInteger(months)) throw new RangeError('Months must be an integer');
  const date = readDateKey(dateKey);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1 + months;
  const lastDay = calendarDate(year, month + 1, 0).getUTCDate();
  return calendarKey(calendarDate(year, month, Math.min(date.getUTCDate(), lastDay)));
}

export function getIsoWeekKey(dateKey: string): string {
  const thursday = readDateKey(dateKey);
  const weekday = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday);
  const weekYear = thursday.getUTCFullYear();
  const daysSinceYearStart = (thursday.getTime() - calendarDate(weekYear, 1, 1).getTime()) / DAY_MS;
  const week = Math.floor(daysSinceYearStart / 7) + 1;
  return `${String(weekYear).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
}

export function getMonthlyKey(dateKey: string): string {
  return calendarKey(readDateKey(dateKey)).slice(0, 7);
}

export function getPeriodKeyForCadence(dateKey: string, cadence: Cadence): string {
  switch (cadence) {
    case 'daily':
      return calendarKey(readDateKey(dateKey));
    case 'weekly':
      return getIsoWeekKey(dateKey);
    case 'monthly':
      return getMonthlyKey(dateKey);
  }
}

/** Return the final calendar date of the period containing the supplied date. */
export function getPeriodEndDateKey(dateKey: string, cadence: Cadence): string {
  const date = readDateKey(dateKey);
  switch (cadence) {
    case 'daily':
      return dateKey;
    case 'weekly':
      date.setUTCDate(date.getUTCDate() + 7 - (date.getUTCDay() || 7));
      return calendarKey(date);
    case 'monthly':
      return calendarKey(calendarDate(date.getUTCFullYear(), date.getUTCMonth() + 2, 0));
  }
}

/** Return the first calendar date of a period identified by its canonical key. */
export function getPeriodStartDateKey(periodKey: string, cadence: Cadence): string {
  switch (cadence) {
    case 'daily':
      return calendarKey(readDateKey(periodKey));
    case 'weekly': {
      const week = Number(periodKey.slice(6));
      const firstSunday = getPeriodEndDateKey(`${periodKey.slice(0, 4)}-01-04`, 'weekly');
      const monday = addDays(firstSunday, (week - 1) * 7 - 6);
      if (getIsoWeekKey(monday) === periodKey) return monday;
      throw new RangeError(`Invalid ISO week key: ${periodKey}`);
    }
    case 'monthly':
      return calendarKey(readDateKey(`${periodKey}-01`));
  }
}

/** Return chronological keys including the end date, or an empty range for zero days. */
export function getDateKeysInRange(endDateKey: string, days: number): string[] {
  if (!Number.isSafeInteger(days) || days < 0) {
    throw new RangeError('Range length must be a nonnegative integer');
  }
  const date = readDateKey(endDateKey);
  const keys = new Array<string>(days);
  for (let index = days - 1; index >= 0; index--) {
    keys[index] = calendarKey(date);
    date.setUTCDate(date.getUTCDate() - 1);
  }
  return keys;
}

export function isPeriodClosed(periodKey: string, cadence: Cadence, todayDateKey: string): boolean {
  return periodKey < getPeriodKeyForCadence(todayDateKey, cadence);
}

export function formatPeriodLabel(periodKey: string, cadence: Cadence): string {
  switch (cadence) {
    case 'daily': {
      const date = readDateKey(periodKey);
      return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCDate()}`;
    }
    case 'weekly':
      return periodKey.slice(5);
    case 'monthly': {
      const date = readDateKey(`${periodKey}-01`);
      return `${MONTH_NAMES[date.getUTCMonth()]} ${periodKey.slice(0, 4)}`;
    }
  }
}
