import { describe, expect, it } from 'vitest';
import {
  computeMomentumAndScores, createGoalSchema, createTaskSchema, goalDayLabel, goalPeriodKey, isOpenGoal, oneDayGroups, oneDaySpan,
  repeatHint, repeatOf, updateGoalSchema, updateTaskSchema,
} from '@progress-graph/core';
import type { Goal } from '@progress-graph/core';

const TODAY = '2026-12-27';
const once = (id: string, onDate: string, weight = 5): Goal => ({
  id, title: id, category: 'General', cadence: 'daily', weight, onDate, ...oneDaySpan(onDate),
});
const daily: Goal = { id: 'read', title: 'read', category: 'Mind', cadence: 'daily', weight: 5, createdAt: '2026-12-20T08:00:00.000Z', archivedAt: null };

describe('one-day goals', () => {
  it('belong to their own day only', () => {
    const goal = once('call', '2026-12-28');
    expect([repeatOf(goal), repeatOf(daily)]).toEqual(['once', 'daily']);
    expect([goalPeriodKey(goal, TODAY), goalPeriodKey(daily, TODAY)]).toEqual(['2026-12-28', TODAY]);
    expect([isOpenGoal(goal, TODAY), isOpenGoal(goal, '2026-12-28'), isOpenGoal(goal, '2026-12-29')]).toEqual([true, true, false]);
    expect([isOpenGoal(daily, TODAY), isOpenGoal({ ...daily, archivedAt: daily.createdAt }, TODAY)]).toEqual([true, false]);
  });

  it('are listed by day, the days behind apart and latest first, by priority within a day', () => {
    const goals = [once('later', '2027-01-03'), once('low', TODAY, 2), once('high', TODAY, 8), once('old', '2026-12-20'), once('last', '2026-12-26'), once('next', '2026-12-28'), daily];
    const { upcoming, past } = oneDayGroups(goals, TODAY);
    const names = (groups: typeof upcoming) => groups.map(({ label, goals: list }) => [label, list.map(({ id }) => id)]);
    expect(names(upcoming)).toEqual([['Today', ['high', 'low']], ['Tomorrow', ['next']], ['Sun, Jan 3, 2027', ['later']]]);
    expect(names(past)).toEqual([['Yesterday', ['last']], ['Dec 20', ['old']]]);
  });

  it('name days ahead with their weekday and other years with the year', () => {
    expect(goalDayLabel('2026-12-30', TODAY)).toBe('Wed, Dec 30');
    expect(goalDayLabel('2025-12-24', TODAY)).toBe('Dec 24, 2025');
  });

  it('move the score by their priority on their day, and count as missed once it is over', () => {
    const done = once('done', '2026-12-25', 8);
    const missed = once('missed', '2026-12-26', 2);
    const open = once('open', TODAY, 8);
    const ahead = once('ahead', '2026-12-28', 8);
    const { points, summary } = computeMomentumAndScores({
      goals: [done, missed, open, ahead],
      checkIns: [{ goalId: 'done', periodKey: '2026-12-25', status: 'done', createdAt: '2026-12-25T18:00:00.000Z' }],
      endDateKey: TODAY, range: '7d',
    });
    expect(Object.fromEntries(points.map(({ periodKey, delta }) => [periodKey, delta])))
      .toMatchObject({ '2026-12-24': 0, '2026-12-25': 8, '2026-12-26': -2, '2026-12-27': 0 });
    expect(summary).toMatchObject({ currentIndex: 106, totalDone: 1, totalNotDone: 1, bestStreakDays: 1 });
    expect(points.at(-1)?.pendingCount).toBe(1);
  });
});

describe('what a repeat means', () => {
  it('stays true for automatic goals that count days', () => {
    expect((['daily', 'weekly', 'monthly', 'once'] as const).map((repeat) => repeatHint(repeat)))
      .toEqual(['Every day', 'Once a week, Mon to Sun', 'Once a month', 'One day only']);
    expect(repeatHint('weekly', 3)).toBe('3 days a week, Mon to Sun');
    expect(repeatHint('monthly', 12)).toBe('12 days a month');
    expect([repeatHint('weekly', null), repeatHint('monthly', null)]).toEqual(['Every week, Mon to Sun', 'Every month']);
  });
});

describe('goal input', () => {
  const input = { title: 'Call the bank', category: 'Home', cadence: 'daily', weight: 8 };
  it('takes a real day, and null only to make it repeat', () => {
    expect(createGoalSchema.parse({ ...input, onDate: '2026-12-28' })).toEqual({ ...input, onDate: '2026-12-28' });
    for (const onDate of ['2026-02-30', 'tomorrow', null]) expect(createGoalSchema.safeParse({ ...input, onDate }).success).toBe(false);
    expect(updateGoalSchema.parse({ onDate: null })).toEqual({ onDate: null });
  });
});

describe('task input of apps from before one-day goals', () => {
  const id = '0b7c5f0e-6a0e-4b39-9d0a-0f4c7f0c2f11';
  it('takes a title and a real day', () => {
    expect(createTaskSchema.parse({ id, title: '  Post the letter ', dateKey: '2026-12-28' })).toEqual({ id, title: 'Post the letter', dateKey: '2026-12-28' });
    for (const bad of [
      { title: '', dateKey: '2026-12-28' }, { title: 'x'.repeat(121), dateKey: '2026-12-28' }, { title: 'x', dateKey: '2026-02-30' },
      { title: 'x', dateKey: '2026-12-28', id: 'mine' }, { title: 'x', dateKey: '2026-12-28', remindAt: '9 AM' },
      { title: 'x', dateKey: '2026-12-28', userId: 'b' }, { title: 'x', dateKey: '2026-12-28', doneAt: 'yes' },
    ]) expect(createTaskSchema.safeParse(bad).success).toBe(false);
  });
  it('needs something to change', () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false);
    expect(updateTaskSchema.safeParse({ id }).success).toBe(false);
    expect(updateTaskSchema.parse({ doneAt: null, remindAt: null })).toEqual({ doneAt: null, remindAt: null });
  });
});
