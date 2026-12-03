import { addDays, formatDateKey, getPeriodKeyForCadence, parseDateKey } from '@progress-graph/core';
import type { Cadence, CheckInStatus, MealType, Reminder, TrendStatus } from '@progress-graph/core';

/* ---------------------------- Dates ---------------------------- */

/** The user's local civil date, not the server's UTC date. */
export function localTodayKey(now = new Date()) {
  return formatDateKey(now);
}

export function shiftDateKey(dateKey: string, days: number) {
  return addDays(dateKey, days);
}

export function currentPeriodKey(dateKey: string, cadence: Cadence) {
  return getPeriodKeyForCadence(dateKey, cadence);
}

export function formatLongDate(dateKey: string) {
  return parseDateKey(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatWeekdayDate(dateKey: string) {
  return parseDateKey(dateKey).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

export function formatShortDate(dateKey: string) {
  return parseDateKey(dateKey).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function relativeDayLabel(dateKey: string, todayKey: string) {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === addDays(todayKey, -1)) return 'Yesterday';
  if (dateKey === addDays(todayKey, 1)) return 'Tomorrow';
  return parseDateKey(dateKey).toLocaleDateString('en-US', { weekday: 'long' });
}

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/* ---------------------------- Numbers ---------------------------- */

export function formatNumber(value: number, digits = 0) {
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Signed with a true minus sign: +12.5, −6.0, 0.0 */
export function formatSigned(value: number, digits = 1) {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return (0).toFixed(digits);
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(digits)}`;
}

export function formatPercent(value: number | null | undefined, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

/** Grams/kcal rounded for display: 12.34 → "12.3", 12 → "12". */
export function formatAmount(value: number, digits = 1) {
  const fixed = Number(value.toFixed(digits));
  return Number.isInteger(fixed) ? String(fixed) : fixed.toFixed(digits);
}

export function roundTo(value: number, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/* ---------------------------- Semantics ---------------------------- */

export type Tone = 'done' | 'semi' | 'miss' | 'neutral';

export function trendTone(status: TrendStatus): Tone {
  return status === 'climbing' ? 'done' : status === 'declining' ? 'miss' : 'semi';
}

export function trendLabel(status: TrendStatus) {
  return status === 'climbing' ? 'Climbing' : status === 'declining' ? 'Slipping' : 'Steady';
}

export function deltaStatus(delta: number): TrendStatus {
  const rounded = Number(delta.toFixed(1));
  return rounded > 0 ? 'climbing' : rounded < 0 ? 'declining' : 'steady';
}

/** Period score threshold color: ≥80 done, ≥50 semi, otherwise miss. */
export function scoreTone(rate: number | null | undefined): Tone {
  if (rate === null || rate === undefined) return 'neutral';
  if (rate >= 80) return 'done';
  if (rate >= 50) return 'semi';
  return 'miss';
}

export function statusLabel(status: CheckInStatus) {
  switch (status) {
    case 'done': return 'Done';
    case 'semi_done': return 'Semi';
    case 'not_done': return 'Miss';
    default: return 'Pending';
  }
}

/** Momentum impact of a check-in for a goal with weight W: done +W, semi 0, miss −W. */
export function momentumImpact(status: CheckInStatus, weight: number) {
  if (status === 'done') return weight;
  if (status === 'not_done') return -weight;
  return 0;
}

export const CADENCE_LABEL: Record<Cadence, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
export const CADENCE_PERIOD: Record<Cadence, string> = { daily: 'Today', weekly: 'This week', monthly: 'This month' };

export const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks',
};

/** Default meal for the current local time. */
export function mealForTime(now = new Date()): MealType {
  const hour = now.getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snack';
}

/* ---------------------------- Reminders ---------------------------- */

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function minutesOf(timeOfDay: string) {
  const [hours, minutes] = timeOfDay.split(':').map(Number);
  return hours * 60 + minutes;
}

export function formatTimeOfDay(timeOfDay: string) {
  const total = minutesOf(timeOfDay);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

export function formatDays(days: number[]) {
  if (days.length === 0 || days.length === 7) return 'Every day';
  const sorted = [...days].sort();
  if (sorted.join() === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join() === '0,6') return 'Weekends';
  return sorted.map((day) => WEEKDAY_SHORT[day]).join(', ');
}

export function isScheduledOn(reminder: Pick<Reminder, 'daysOfWeek'>, date: Date) {
  return reminder.daysOfWeek.length === 0 || reminder.daysOfWeek.includes(date.getDay());
}

/** A reminder is due when it is enabled, scheduled today, its time has passed and it is not dismissed today. */
export function isReminderDue(
  reminder: Pick<Reminder, 'enabled' | 'daysOfWeek' | 'timeOfDay' | 'lastDismissedDate'>,
  now: Date,
) {
  if (!reminder.enabled || !isScheduledOn(reminder, now)) return false;
  if (reminder.lastDismissedDate === localTodayKey(now)) return false;
  return now.getHours() * 60 + now.getMinutes() >= minutesOf(reminder.timeOfDay);
}

export function initials(name: string | null | undefined, email?: string) {
  const source = (name ?? '').trim() || (email ?? '').trim();
  return (source[0] ?? '?').toUpperCase();
}
