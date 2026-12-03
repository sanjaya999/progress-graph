import { addDays, formatDateKey, getIsoWeekKey, getPeriodStartDateKey, parseDateKey } from '@progress-graph/core';
import type { TrendStatus } from '@progress-graph/core';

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

/** Thousands separators without relying on Intl in Hermes. */
export function formatNumber(value: number, decimals = 0): string {
  const [whole, fraction] = Math.abs(value).toFixed(decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = value < 0 && Number(value.toFixed(decimals)) !== 0 ? '−' : '';
  return `${sign}${grouped}${fraction ? `.${fraction}` : ''}`;
}

/** Up to one decimal, without a trailing ".0". */
export function formatAmount(value: number): string {
  return formatNumber(value, Number.isInteger(Math.round(value * 10) / 10) ? 0 : 1);
}

export function trendOf(delta: number): TrendStatus {
  if (Math.abs(delta) < 0.5) return 'steady';
  return delta > 0 ? 'climbing' : 'declining';
}

export const TREND_LABEL: Record<TrendStatus, string> = {
  climbing: 'Climbing',
  steady: 'Steady',
  declining: 'Slipping',
};

/** "+12.0", "−4.0" (true minus), "0.0". */
export function signedDelta(delta: number): string {
  if (trendOf(delta) === 'steady') return '0.0';
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)}`;
}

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
