/**
 * Number and time formatting with no runtime imports, so the widgets' pure view models
 * and their tests can use it. format.ts re-exports it for the app.
 */
import type { TrendStatus } from '@progress-graph/core';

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

/** "9:00 PM" for "21:00". */
export function timeLabel(timeOfDay: string): string {
  const [hour, minute] = timeOfDay.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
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
