import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatDateKey,
  formatPeriodLabel,
  getDateKeysInRange,
  getIsoWeekKey,
  getMonthlyKey,
  getPeriodEndDateKey,
  getPeriodKeyForCadence,
  getPeriodStartDateKey,
  isPeriodClosed,
  parseDateKey,
  upsertCheckInSchema,
  upsertDailyNoteSchema,
} from '@progress-graph/core';

describe('date keys', () => {
  it('round-trips local dates and preserves years below 100', () => {
    const leapDay = parseDateKey('2024-02-29');
    expect(leapDay.getHours()).toBe(0);
    expect(formatDateKey(leapDay)).toBe('2024-02-29');
    expect(formatDateKey(new Date(2026, 11, 2, 23, 50))).toBe('2026-12-02');
    expect(formatDateKey(parseDateKey('0099-12-31'))).toBe('0099-12-31');
  });

  it('adds calendar days through leap days, year boundaries and DST changes', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-01-01', -1)).toBe('2024-12-31');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02');
  });

  it('returns an inclusive, chronological range', () => {
    expect(getDateKeysInRange('2026-01-02', 4)).toEqual([
      '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02',
    ]);
    expect(getDateKeysInRange('2026-01-02', 0)).toEqual([]);
  });

  it.each(['2026-02-29', '2026-04-31', '2026-13-01', '2026-2-01', '2026-01-01Z'])(
    'rejects invalid date key %s',
    (key) => {
      expect(() => parseDateKey(key)).toThrow(RangeError);
      expect(upsertDailyNoteSchema.safeParse({ dateKey: key, content: 'Notes' }).success).toBe(false);
    },
  );
});

describe('period keys', () => {
  it.each([
    ['2019-12-30', '2020-W01'],
    ['2020-12-31', '2020-W53'],
    ['2021-01-03', '2020-W53'],
    ['2021-01-04', '2021-W01'],
    ['2026-12-02', '2026-W49'],
  ])('maps %s to ISO week %s', (dateKey, weekKey) => {
    expect(getIsoWeekKey(dateKey)).toBe(weekKey);
  });

  it('returns cadence key, boundaries, and chart label', () => {
    expect(getPeriodKeyForCadence('2026-12-02', 'daily')).toBe('2026-12-02');
    expect(getPeriodKeyForCadence('2026-12-02', 'weekly')).toBe('2026-W49');
    expect(getPeriodKeyForCadence('2026-12-02', 'monthly')).toBe('2026-12');
    expect(getMonthlyKey('2027-01-01')).toBe('2027-01');
    expect(getPeriodStartDateKey('2020-W53', 'weekly')).toBe('2020-12-28');
    expect(getPeriodEndDateKey('2020-12-31', 'weekly')).toBe('2021-01-03');
    expect(getPeriodEndDateKey('2024-02-15', 'monthly')).toBe('2024-02-29');
    expect(getPeriodEndDateKey('2026-12-02', 'monthly')).toBe('2026-12-31');
    expect(formatPeriodLabel('2026-12-02', 'daily')).toBe('Dec 2');
    expect(formatPeriodLabel('2026-W49', 'weekly')).toBe('W49');
    expect(formatPeriodLabel('2026-12', 'monthly')).toBe('Dec 2026');
  });

  it('keeps the current period open through its final day', () => {
    expect(isPeriodClosed('2026-12-31', 'daily', '2026-12-31')).toBe(false);
    expect(isPeriodClosed('2026-12-31', 'daily', '2027-01-01')).toBe(true);
    expect(isPeriodClosed('2020-W53', 'weekly', '2021-01-03')).toBe(false);
    expect(isPeriodClosed('2020-W53', 'weekly', '2021-01-04')).toBe(true);
    expect(isPeriodClosed('2026-12', 'monthly', '2026-12-31')).toBe(false);
    expect(isPeriodClosed('2026-12', 'monthly', '2027-01-01')).toBe(true);
    expect(isPeriodClosed('2027-01', 'monthly', '2026-12-31')).toBe(false);
  });

  it('validates canonical keys and accepts week 53 only in years with 53 ISO weeks', () => {
    const checkIn = { goalId: 'goal-1', status: 'done' };
    for (const periodKey of ['2020-W53', '2026-W49', '2026-12', '2024-02-29']) {
      expect(upsertCheckInSchema.safeParse({ ...checkIn, periodKey }).success).toBe(true);
    }
    for (const periodKey of ['2021-W53', '2026-W00', '2026-13', '2026-02-30', 'invalid']) {
      expect(upsertCheckInSchema.safeParse({ ...checkIn, periodKey }).success).toBe(false);
    }
  });
});
