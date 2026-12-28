import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTaskSchema, doneTasks, formatDateKey, lateLabel, openTaskGroups, repeatHint, taskDayLabel, taskDetailChanges, tasksOnToday, updateTaskSchema,
} from '@progress-graph/core';
import type { Task } from '@progress-graph/core';

const task = (id: string, dateKey: string, doneAt: string | null = null): Task => ({
  id, title: id, weight: 5, category: 'General', description: null, dateKey, doneAt, remindAt: null, createdAt: `2026-12-01T00:00:0${id.length}.000Z`, updatedAt: '2026-12-01T00:00:00.000Z',
});
const ids = (tasks: Task[]) => tasks.map(({ id }) => id);
const at = (local: string) => new Date(local).toISOString();

afterEach(() => vi.unstubAllEnvs());

describe('tasks by day', () => {
  const tasks = [
    task('later', '2027-01-03'), task('tomorrow', '2026-12-28'), task('today', '2026-12-27'), task('yesterday', '2026-12-26'),
    task('old', '2026-12-20'), task('ticked', '2026-12-27', at('2026-12-27T09:00:00')), task('past', '2026-12-25', at('2026-12-25T09:00:00')),
  ];

  it('shows today and what was left over, never a later day', () => {
    expect(ids(tasksOnToday(tasks, '2026-12-27'))).toEqual(['old', 'yesterday', 'today', 'ticked']);
  });

  it('groups Plans into Overdue, Today, Tomorrow and dates', () => {
    expect(openTaskGroups(tasks, '2026-12-27').map(({ label, tasks: group }) => [label, ids(group)])).toEqual([
      ['Overdue', ['old', 'yesterday']], ['Today', ['today']], ['Tomorrow', ['tomorrow']], ['Sun, Jan 3, 2027', ['later']],
    ]);
    expect(ids(doneTasks(tasks))).toEqual(['ticked', 'past']);
    expect(openTaskGroups([], '2026-12-27')).toEqual([]);
  });

  it('orders each day by priority, keeping the order within a priority and after a tick', () => {
    const day = '2026-12-27';
    const rows = [task('low', day), task('mid', day), task('hi', day), task('high', day)].map((row, i) =>
      ({ ...row, weight: [1, 5, 7, 10][i] }));
    expect(ids(openTaskGroups(rows, day)[0].tasks)).toEqual(['hi', 'high', 'mid', 'low']);
    rows[2].doneAt = at('2026-12-27T10:00:00');
    expect(ids(tasksOnToday(rows, day))).toEqual(['hi', 'high', 'mid', 'low']);
  });

  it('labels only open tasks as late', () => {
    expect(lateLabel(task('a', '2026-12-26'), '2026-12-27')).toBe('Yesterday');
    expect(lateLabel(task('a', '2026-12-24'), '2026-12-27')).toBe('Dec 24');
    expect(lateLabel(task('a', '2025-12-24'), '2026-12-27')).toBe('Dec 24, 2025');
    expect(lateLabel(task('a', '2026-12-27'), '2026-12-27')).toBeNull();
    expect(lateLabel(task('a', '2026-12-26', at('2026-12-27T08:00:00')), '2026-12-27')).toBeNull();
    expect(taskDayLabel('2026-12-30', '2026-12-27')).toBe('Wed, Dec 30');
  });
});

describe('midnight and time zones', () => {
  const zone = (name: string) => vi.stubEnv('TZ', name);

  it('carries an open task over at local midnight and drops a ticked one', () => {
    zone('Asia/Kathmandu');
    const open = task('open', '2026-12-27');
    const ticked = task('ticked', '2026-12-27', '2026-12-27T18:14:00.000Z'); // 11:59 PM in Kathmandu
    const before = formatDateKey(new Date('2026-12-27T18:14:59.000Z'));
    const after = formatDateKey(new Date('2026-12-27T18:15:00.000Z'));
    expect([before, after]).toEqual(['2026-12-27', '2026-12-28']);
    expect(ids(tasksOnToday([open, ticked], before))).toEqual(['open', 'ticked']);
    expect(ids(tasksOnToday([open, ticked], after))).toEqual(['open']);
    expect(lateLabel(open, after)).toBe('Yesterday');
  });

  it('keeps the chosen day when the phone moves to another zone', () => {
    const tomorrow = task('tomorrow', '2026-12-28');
    const now = new Date('2026-12-27T20:00:00.000Z');
    zone('Asia/Kathmandu'); // Dec 28, 1:45 AM
    expect(ids(tasksOnToday([tomorrow], formatDateKey(now)))).toEqual(['tomorrow']);
    zone('America/Los_Angeles'); // Dec 27, noon
    expect(ids(tasksOnToday([tomorrow], formatDateKey(now)))).toEqual([]);
    expect(openTaskGroups([tomorrow], formatDateKey(now))[0].label).toBe('Tomorrow');
  });

  it('reads the day of a tick where the phone is now', () => {
    const ticked = task('ticked', '2026-12-27', '2026-12-28T02:00:00.000Z');
    zone('America/Los_Angeles'); // ticked Dec 27, 6 PM
    expect(ids(tasksOnToday([ticked], '2026-12-27'))).toEqual(['ticked']);
    zone('Asia/Kathmandu'); // the same moment is Dec 28, 7:45 AM
    expect(ids(tasksOnToday([ticked], '2026-12-28'))).toEqual(['ticked']);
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

describe('task input', () => {
  const id = '0b7c5f0e-6a0e-4b39-9d0a-0f4c7f0c2f11';
  it('takes a title and a real day', () => {
    expect(createTaskSchema.parse({ id, title: '  Post the letter ', dateKey: '2026-12-28' })).toEqual({ id, title: 'Post the letter', dateKey: '2026-12-28' });
    for (const bad of [
      { title: '', dateKey: '2026-12-28' }, { title: 'x'.repeat(121), dateKey: '2026-12-28' }, { title: 'x', dateKey: '2026-02-30' },
      { title: 'x', dateKey: '2026-12-28', id: 'mine' }, { title: 'x', dateKey: '2026-12-28', remindAt: '9 AM' },
      { title: 'x', dateKey: '2026-12-28', userId: 'b' }, { title: 'x', dateKey: '2026-12-28', doneAt: 'yes' },
    ]) expect(createTaskSchema.safeParse(bad).success).toBe(false);
  });
  it('refuses invalid details on create and update', () => {
    for (const bad of [{ weight: 0 }, { weight: 11 }, { weight: 4.5 }, { category: ' ' }, { category: 'x'.repeat(81) }, { description: 'x'.repeat(2001) }]) {
      expect(createTaskSchema.safeParse({ title: 'Read', dateKey: '2026-12-28', ...bad }).success).toBe(false);
      expect(updateTaskSchema.safeParse(bad).success).toBe(false);
    }
  });
  it('sends only changed details and preserves a nonstandard weight', () => {
    const original = { category: 'Work', description: 'Call', weight: 9 };
    const fields = { category: ' Work ', description: 'Call', priority: 'high' } as const;
    expect(taskDetailChanges(fields, original)).toEqual({});
    expect(taskDetailChanges({ ...fields, description: '', priority: 'low' }, original)).toEqual({ description: null, weight: 2 });
    expect(taskDetailChanges({ category: '', description: '', priority: 'medium' })).toEqual({});
  });
  it('needs something to change', () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false);
    expect(updateTaskSchema.safeParse({ id }).success).toBe(false);
    expect(updateTaskSchema.parse({ doneAt: null, remindAt: null })).toEqual({ doneAt: null, remindAt: null });
  });
});
