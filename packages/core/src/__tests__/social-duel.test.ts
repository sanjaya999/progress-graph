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
  it('runs a week from Monday and keeps last week whole', () => {
    expect(duelDates('week', '2026-12-23')).toEqual(week);
    expect(duelDates('week', '2026-12-21')).toEqual({ startDateKey: '2026-12-21', endDateKey: '2026-12-21' });
    expect(duelDates('week', '2026-12-27')).toEqual({ startDateKey: '2026-12-21', endDateKey: '2026-12-27' });
    expect(duelDates('last_week', '2026-12-23')).toEqual({ startDateKey: '2026-12-14', endDateKey: '2026-12-20' });
    expect(duelDates('30d', '2026-12-23')).toEqual({ startDateKey: '2026-11-24', endDateKey: '2026-12-23' });
    expect(duelDateKeys('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('duel line', () => {
  it('does not reward having more goals', () => {
    const one = computeDuelLine({
      ...week, todayDateKey: '2026-12-24', goals: [goal('a', 2)],
      checkIns: ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => log('a', day, 'done')),
    });
    const goals = ['a', 'b', 'c', 'd'].map((id) => goal(id, 8));
    const many = computeDuelLine({
      ...week, todayDateKey: '2026-12-24', goals,
      checkIns: goals.flatMap(({ id }) => ['2026-12-21', '2026-12-22', '2026-12-23'].map((day) => log(id, day, 'done'))),
    });
    expect(one).toEqual({ points: [110, 120, 130], percent: 100 });
    expect(many).toEqual(one);
  });

  it('falls for missed days, holds for partly done ones and weighs by priority', () => {
    const line = computeDuelLine({
      ...week, todayDateKey: '2026-12-24', goals: [goal('big', 8), goal('small', 2)],
      checkIns: [log('big', '2026-12-21', 'done'), log('big', '2026-12-22', 'semi_done'), log('small', '2026-12-22', 'semi_done')],
    });
    // Day 1: +8 −2 of 10. Day 2: both partly done. Day 3: both missed.
    expect(line.points).toEqual([106, 106, 96]);
    expect(line.percent).toBe(43);
  });

  it('measures an unfinished today against everything due, without counting open goals as missed', () => {
    const goals = [goal('a', 5), goal('b', 5)];
    const input = { ...week, todayDateKey: '2026-12-23', goals };
    const before = [log('a', '2026-12-21', 'done'), log('b', '2026-12-21', 'done'), log('a', '2026-12-22', 'done'), log('b', '2026-12-22', 'done')];
    expect(computeDuelLine({ ...input, checkIns: before }).points).toEqual([110, 120, 120]);
    expect(computeDuelLine({ ...input, checkIns: [...before, log('a', '2026-12-23', 'done')] }).points).toEqual([110, 120, 125]);
  });

  it('stops at the person’s own today and is flat without goals', () => {
    expect(computeDuelLine({ ...week, todayDateKey: '2026-12-22', goals: [], checkIns: [] })).toEqual({ points: [100, 100], percent: null });
    expect(computeDuelLine({ ...week, todayDateKey: '2026-12-20', goals: [], checkIns: [] })).toEqual({ points: [], percent: null });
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
