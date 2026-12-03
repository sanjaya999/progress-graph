import { describe, expect, it } from 'vitest';
import {
  clampDateKey, endOfWeek, formatMonthTitle, formatPillDate, formatRangeLabel, isSelectable, isWithin,
  mondayIndex, monthGrid, monthOf, shiftMonth, startOfWeek, weekOf,
} from './calendar-math';

describe('calendar math', () => {
  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-03', -14)).toBe('2025-01');
    expect(shiftMonth('2026-03', 0)).toBe('2026-03');
  });

  it('extracts month keys', () => {
    expect(monthOf('2026-12-03')).toBe('2026-12');
  });

  it('indexes weekdays Monday-first', () => {
    expect(mondayIndex('2026-11-30')).toBe(0); // Monday
    expect(mondayIndex('2026-12-03')).toBe(3); // Thursday
    expect(mondayIndex('2026-12-06')).toBe(6); // Sunday
  });

  it('computes Mon–Sun weeks, including across months and years', () => {
    expect(startOfWeek('2026-12-03')).toBe('2026-11-30');
    expect(endOfWeek('2026-12-03')).toBe('2026-12-06');
    expect(weekOf('2027-01-01')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30');
    expect(endOfWeek('2026-12-06')).toBe('2026-12-06');
  });

  it('builds a fixed six-week Monday-first grid', () => {
    const grid = monthGrid('2026-12');
    expect(grid).toHaveLength(6);
    grid.forEach((week) => expect(week).toHaveLength(7));
    expect(grid[0][0]).toBe('2026-11-30');
    expect(grid[0][1]).toBe('2026-12-01');
    expect(grid[5][6]).toBe('2027-01-10');
    // February 2027 starts on a Monday.
    expect(monthGrid('2027-02')[0][0]).toBe('2027-02-01');
    // Leap-year February is fully covered.
    expect(monthGrid('2028-02').flat()).toContain('2028-02-29');
  });

  it('handles range membership, clamping and selectability', () => {
    const range = { start: '2026-11-30', end: '2026-12-06' };
    expect(isWithin('2026-11-30', range)).toBe(true);
    expect(isWithin('2026-12-06', range)).toBe(true);
    expect(isWithin('2026-12-07', range)).toBe(false);
    expect(isWithin('2026-12-01', null)).toBe(false);
    expect(clampDateKey('2026-12-10', undefined, '2026-12-03')).toBe('2026-12-03');
    expect(clampDateKey('2020-01-01', '2024-01-01')).toBe('2024-01-01');
    expect(isSelectable('2026-12-04', undefined, '2026-12-03')).toBe(false);
    expect(isSelectable('2026-12-03', undefined, '2026-12-03')).toBe(true);
  });

  it('formats labels', () => {
    expect(formatMonthTitle('2026-12')).toBe('December 2026');
    expect(formatPillDate('2026-12-03', '2026-12-03')).toBe('Thu, Dec 3');
    expect(formatPillDate('2025-12-03', '2026-12-03')).toContain('2025');
    expect(formatRangeLabel({ start: '2026-11-30', end: '2026-12-06' })).toBe('Nov 30 – Dec 6');
    expect(formatRangeLabel({ start: '2026-12-28', end: '2027-01-03' })).toBe('Dec 28, 2026 – Jan 3, 2027');
  });
});
