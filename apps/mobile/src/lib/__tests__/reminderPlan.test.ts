import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ServerReminder } from '../api';
import { HORIZON_DAYS, planReminders } from '../reminderPlan.ts';
import type { GoalState } from '../reminderPlan.ts';

// Saturday 5 Dec 2026, 09:00 local.
const now = new Date(2026, 11, 5, 9, 0);

function reminder(overrides: Partial<ServerReminder> = {}): ServerReminder {
  return {
    id: 'r1',
    title: 'Speaking',
    channel: 'goal',
    goalId: 'speaking',
    timeOfDay: '21:00',
    daysOfWeek: [],
    enabled: true,
    message: null,
    ...overrides,
  };
}

function goal(overrides: Partial<GoalState> = {}): GoalState {
  return { id: 'speaking', title: 'Speaking', cadence: 'daily', periodEnd: '2026-12-05', ...overrides };
}

const days = (planned: ReturnType<typeof planReminders>) => planned.map((p) => p.identifier.slice(-10));

describe('planReminders', () => {
  it('schedules one notification per day for the horizon, starting later today', () => {
    const planned = planReminders({ reminders: [reminder()], goals: [goal()], now });
    assert.equal(planned.length, HORIZON_DAYS);
    assert.deepEqual(planned[0].date, new Date(2026, 11, 5, 21, 0));
    assert.equal(planned[0].identifier, 'pg-r1-2026-12-05');
  });

  it('skips a time that already passed today', () => {
    const planned = planReminders({ reminders: [reminder({ timeOfDay: '06:30' })], goals: [goal()], now });
    assert.equal(days(planned)[0], '2026-12-06');
  });

  it('keeps only the chosen weekdays', () => {
    // 1 = Monday.
    const planned = planReminders({ reminders: [reminder({ daysOfWeek: [1] })], goals: [goal()], now });
    assert.deepEqual(days(planned), ['2026-12-07', '2026-12-14']);
  });

  it('says a goal is not done yet, and stays quiet today once it is done', () => {
    const open = planReminders({ reminders: [reminder()], goals: [goal()], now, days: 1 });
    assert.equal(open[0].subtitle, 'Not done yet');
    assert.match(open[0].body, /haven’t done this today/);

    const done = planReminders({ reminders: [reminder()], goals: [goal({ status: 'done' })], now, days: 2 });
    assert.deepEqual(days(done), ['2026-12-06']);
    assert.equal(done[0].subtitle, 'Not done yet');
  });

  it('nudges a semi-done goal to finish', () => {
    const [planned] = planReminders({ reminders: [reminder()], goals: [goal({ status: 'semi_done' })], now, days: 1 });
    assert.equal(planned.subtitle, 'Halfway there');
  });

  it('keeps a weekly goal quiet for the rest of a week it is done', () => {
    const weekly = goal({ cadence: 'weekly', status: 'done', periodEnd: '2026-12-06' });
    const planned = planReminders({ reminders: [reminder()], goals: [weekly], now, days: 4 });
    assert.deepEqual(days(planned), ['2026-12-07', '2026-12-08']);
    assert.match(planned[0].body, /this week/);
  });

  it('drops reminders for goals that were deleted or archived', () => {
    assert.deepEqual(planReminders({ reminders: [reminder()], goals: [], now }), []);
  });

  it('lists what is still open in a check-in, and skips a day where everything is logged', () => {
    const checkin = reminder({ id: 'c1', title: 'Check-in', channel: 'checkin', goalId: null });
    const goals = [
      goal({ status: 'not_done' }),
      goal({ id: 'reading', title: 'Reading', status: 'done' }),
      goal({ id: 'writing', title: 'Writing' }),
    ];
    const [today, tomorrow] = planReminders({ reminders: [checkin], goals, now, days: 2 });
    assert.equal(today.body, 'Writing is still open. Mark what you got done.');
    assert.equal(tomorrow.body, 'Speaking, Reading and 1 more are still open. Mark what you got done.');

    const allLogged = goals.map((g) => ({ ...g, status: 'done' as const }));
    assert.deepEqual(days(planReminders({ reminders: [checkin], goals: allLogged, now, days: 2 })), ['2026-12-06']);
  });

  it('prefers the reminder’s own message and leaves other channels unconditional', () => {
    const [mine] = planReminders({ reminders: [reminder({ message: 'Go talk' })], goals: [goal()], now, days: 1 });
    assert.equal(mine.body, 'Go talk');

    const water = reminder({ id: 'w', channel: 'water', goalId: null, title: 'Water' });
    const [planned] = planReminders({ reminders: [water], goals: [], now, days: 1 });
    assert.equal(planned.channelId, 'hydration');
    assert.equal(planned.data.url, '/nutrition');
  });

  it('fires a one-off once, on its date only', () => {
    const once = reminder({ dateKey: '2026-12-08', daysOfWeek: [6] });
    assert.deepEqual(days(planReminders({ reminders: [once], goals: [goal({ periodEnd: '2026-12-08' })], now })), ['2026-12-08']);
    assert.deepEqual(planReminders({ reminders: [reminder({ dateKey: '2026-12-05', timeOfDay: '08:00' })], goals: [goal()], now }), []);
    assert.deepEqual(planReminders({ reminders: [reminder({ dateKey: '2027-03-01' })], goals: [goal()], now }), []);
  });

  it('reminds of an open task once, and of a ticked or deleted one never', () => {
    const task = reminder({ goalId: 'task-1', title: 'Call the bank', dateKey: '2026-12-06', timeOfDay: '17:00' });
    const planned = planReminders({ reminders: [task], goals: [goal()], taskIds: new Set(['task-1']), now });
    assert.deepEqual(days(planned), ['2026-12-06']);
    assert.equal(planned[0].subtitle, 'Task');
    assert.equal(planned[0].data.taskId, 'task-1');
    assert.deepEqual(planReminders({ reminders: [task], goals: [goal()], taskIds: new Set(), now }), []);
    assert.deepEqual(planReminders({ reminders: [task], goals: [goal()], now }), []);
  });

  it('ignores disabled reminders and malformed times', () => {
    const reminders = [reminder({ enabled: false }), reminder({ id: 'bad', timeOfDay: '9pm' })];
    assert.deepEqual(planReminders({ reminders, goals: [goal()], now }), []);
  });

  it('orders by fire time across reminders', () => {
    const reminders = [reminder(), reminder({ id: 'early', timeOfDay: '10:00' })];
    const planned = planReminders({ reminders, goals: [goal()], now, days: 1 });
    assert.deepEqual(planned.map((p) => p.identifier), ['pg-early-2026-12-05', 'pg-r1-2026-12-05']);
  });
});
