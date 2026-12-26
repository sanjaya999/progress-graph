import { describe, expect, it } from 'vitest';
import { computeDuelLine, duelDateKeys, duelDates, duelScore, rankDuel } from '../social';
import type { CheckIn, Goal, RecordedCheckInStatus } from '../types';

// 2026-12-21 is a Monday.
const goal = (id: string, weight: number, extra: Partial<Goal> = {}): Goal => ({
  id, title: id, category: 'General', cadence: 'daily', weight, createdAt: '2026-12-01T00:00:00.000Z', ...extra,
});
const log = (goalId: string, day: string, status: RecordedCheckInStatus): CheckIn => ({
  goalId, periodKey: day, status, createdAt: `${day}T10:00:00.000Z`,
});
const week = { startDateKey: '2026-12-21', endDateKey: '2026-12-23' };

describe('duel ranges', () => {
  it('takes the week from the caller’s date and its end from the last finished day', () => {
    expect(duelDates('week', '2026-12-24', '2026-12-23')).toEqual(week);
    expect(duelDates('week', '2026-12-27', '2026-12-28')).toEqual({ startDateKey: '2026-12-21', endDateKey: '2026-12-27' });
    expect(duelDates('last_week', '2026-12-23', '2026-12-22')).toEqual({ startDateKey: '2026-12-14', endDateKey: '2026-12-20' });
    expect(duelDates('last_week', '2026-12-21', '2026-12-19')).toEqual({ startDateKey: '2026-12-14', endDateKey: '2026-12-19' });
    for (const today of ['2026-12-22', '2026-12-24']) {
      expect(duelDates('30d', today, '2026-12-22')).toEqual({ startDateKey: '2026-11-23', endDateKey: '2026-12-22' });
    }
  });

  it('ends a week that has only begun the day before it starts', () => {
    for (const lastFinished of ['2026-12-19', '2026-12-20']) {
      const dates = duelDates('week', '2026-12-21', lastFinished);
      expect(dates).toEqual({ startDateKey: '2026-12-21', endDateKey: '2026-12-20' });
      const line = computeDuelLine({ ...dates, goals: [goal('a', 2)], checkIns: [log('a', '2026-12-21', 'done')] });
      expect(line).toEqual({ points: [], percent: null });
      expect(duelScore(line)).toBe(100);
    }
  });

  it('lists every date', () => {
    expect(duelDateKeys('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('duel line', () => {
  it('does not reward having more goals', () => {
    const one = computeDuelLine({
      ...week, goals: [goal('a', 2)],
      checkIns: ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => log('a', day, 'done')),
    });
    const goals = ['a', 'b', 'c', 'd'].map((id) => goal(id, 8));
    const many = computeDuelLine({
      ...week, goals,
      checkIns: goals.flatMap(({ id }) => ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => log(id, day, 'done'))),
    });
    expect(one).toEqual({ points: [110, 120, 130], percent: 100 });
    expect(many).toEqual(one);
  });

  it('falls for missed days, holds for partly done ones and weighs by priority', () => {
    const line = computeDuelLine({
      ...week, goals: [goal('big', 8), goal('small', 2)],
      checkIns: [log('big', '2026-12-21', 'done'), log('big', '2026-12-22', 'semi_done'), log('small', '2026-12-22', 'semi_done')],
    });
    // Day 1: +8 −2 of 10. Day 2: both partly done. Day 3: both missed.
    expect(line.points).toEqual([106, 106, 96]);
    expect(line.percent).toBe(43);
  });

  it('says whole numbers, and rounds only what it says', () => {
    const goals = ['a', 'b', 'c'].map((id) => goal(id, 5));
    const checkIns = ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => log('a', day, 'done'));
    // Each day takes three and a third.
    expect(computeDuelLine({ ...week, goals, checkIns })).toEqual({ points: [97, 93, 90], percent: 33 });
  });

  it('does not move for what is done after its last day, daily or weekly', () => {
    const goals = [goal('a', 5), goal('w', 5, { cadence: 'weekly' })];
    const before = [log('a', '2026-12-21', 'done'), log('a', '2026-12-22', 'done')];
    const line = computeDuelLine({ ...week, goals, checkIns: before });
    // The open week counts neither for nor against anyone yet.
    expect(line.points).toEqual([110, 120, 110]);
    const weekly = (day: string): CheckIn => ({ goalId: 'w', periodKey: '2026-W52', status: 'done', createdAt: day });
    expect(computeDuelLine({ ...week, goals, checkIns: [...before, log('a', '2026-12-24', 'done'), weekly('2026-12-24')] })).toEqual(line);
    expect(computeDuelLine({ ...week, goals, checkIns: [...before, weekly('2026-12-23')] }).points).toEqual([110, 120, 120]);
  });

  it('is flat without goals', () => {
    expect(computeDuelLine({ ...week, goals: [], checkIns: [] })).toEqual({ points: [100, 100, 100], percent: null });
  });
});

describe('ranking', () => {
  it('puts the highest first and lets equals share a place', () => {
    const ranked = rankDuel([
      { userId: 'a', points: [100, 90] }, { userId: 'b', points: [100, 120] }, { userId: 'c', points: [120] }, { userId: 'd', points: [] },
    ]);
    expect(ranked.map(({ userId, rank, score }) => [userId, rank, score])).toEqual([['b', 1, 120], ['c', 1, 120], ['d', 3, 100], ['a', 4, 90]]);
    expect(duelScore({ points: [] })).toBe(100);
  });
});
