import { addDays, parseDateKey } from '@progress-graph/core';

/*
 * Pure, timezone-safe calendar helpers. Every value is a civil `YYYY-MM-DD`
 * (or `YYYY-MM`) string, so comparisons are plain lexical string compares and
 * nothing ever drifts across a UTC boundary.
 */

export type DateRange = { start: string; end: string };

/** Monday-first weekday headers. */
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** `YYYY-MM-DD` → `YYYY-MM`. */
export function monthOf(dateKey: string): string {
  return dateKey.slice(0, 7);
}

/** Shift a `YYYY-MM` month key by whole months. */
export function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = index - nextYear * 12 + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

/** 0 = Monday … 6 = Sunday. */
export function mondayIndex(dateKey: string): number {
  return (parseDateKey(dateKey).getDay() + 6) % 7;
}

export function startOfWeek(dateKey: string): string {
  return addDays(dateKey, -mondayIndex(dateKey));
}

export function endOfWeek(dateKey: string): string {
  return addDays(startOfWeek(dateKey), 6);
}

export function weekOf(dateKey: string): DateRange {
  return { start: startOfWeek(dateKey), end: endOfWeek(dateKey) };
}

/**
 * Six Monday-first weeks covering `monthKey`. A fixed six rows keeps the
 * popover height steady while paging between months.
 */
export function monthGrid(monthKey: string): string[][] {
  const first = `${monthKey}-01`;
  const start = startOfWeek(first);
  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)),
  );
}

export function isWithin(dateKey: string, range: DateRange | null | undefined): boolean {
  return !!range && dateKey >= range.start && dateKey <= range.end;
}

export function clampDateKey(dateKey: string, min?: string, max?: string): string {
  if (min && dateKey < min) return min;
  if (max && dateKey > max) return max;
  return dateKey;
}

export function isSelectable(dateKey: string, min?: string, max?: string): boolean {
  return (!min || dateKey >= min) && (!max || dateKey <= max);
}

/** `2026-12` → `December 2026`. */
export function formatMonthTitle(monthKey: string): string {
  return parseDateKey(`${monthKey}-01`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** `2026-12-03` → `Thu, Dec 3` (adds the year when it differs from `todayKey`). */
export function formatPillDate(dateKey: string, todayKey?: string): string {
  const sameYear = !todayKey || dateKey.slice(0, 4) === todayKey.slice(0, 4);
  return parseDateKey(dateKey).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** `Nov 30 – Dec 6` / `Dec 28, 2026 – Jan 3, 2027`. */
export function formatRangeLabel(range: DateRange): string {
  const start = parseDateKey(range.start);
  const end = parseDateKey(range.end);
  const crossYear = range.start.slice(0, 4) !== range.end.slice(0, 4);
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', ...(crossYear ? { year: 'numeric' } : {}) };
  return `${start.toLocaleDateString('en-US', options)} – ${end.toLocaleDateString('en-US', options)}`;
}

/** Full accessible label for a day cell: `Thursday, December 3, 2026`. */
export function formatAccessibleDate(dateKey: string): string {
  return parseDateKey(dateKey).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
