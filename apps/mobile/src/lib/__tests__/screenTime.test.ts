import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  EVENT,
  buildUsage,
  categoryTotals,
  dayRange,
  dayRanges,
  dayStats,
  dailyCompletion,
  dateKeyOf,
  formatClock,
  habits,
  impact,
  limitCheckIns,
  rememberDays,
  formatDuration,
  hourLabel,
  hourTick,
  limitHistory,
  limitStatus,
  limitUsedMs,
  weekStats,
} from '../screenTime.ts';
import type { RawUsageEvents } from '../screenTime.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = dayRange(new Date(2026, 11, 12));
const at = (hour: number, minute = 0, second = 0) => DAY.start + hour * HOUR + minute * MIN + second * 1000;

type Event = [type: number, time: number, app?: string, activity?: string];

function raw(events: Event[]): RawUsageEvents {
  const packageNames: string[] = [];
  const classNames: string[] = [];
  const index = (list: string[], name: string) => (list.includes(name) ? list.indexOf(name) : list.push(name) - 1);
  return {
    types: events.map(([type]) => type),
    times: events.map(([, time]) => time),
    packages: events.map(([, , app = '']) => index(packageNames, app)),
    classes: events.map(([, , , activity = '']) => index(classNames, activity)),
    packageNames,
    classNames,
  };
}

const usage = (events: Event[], now = DAY.end, hidden: string[] = ['launcher']) =>
  buildUsage(raw(events), { now, hidden: new Set(hidden) });

describe('visits', () => {
  test('an app is on screen from its resume to its pause', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'yt', 'Main'],
      [EVENT.paused, at(9, 30), 'yt', 'Main'],
    ]);
    assert.deepEqual(visits, [{ app: 'yt', start: at(9), end: at(9, 30) }]);
  });

  test('moving between screens inside one app stays one visit', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'yt', 'Main'],
      [EVENT.paused, at(9, 10), 'yt', 'Main'],
      [EVENT.resumed, at(9, 10, 0.3), 'yt', 'Player'],
      [EVENT.paused, at(9, 20), 'yt', 'Player'],
    ]);
    assert.deepEqual(visits, [{ app: 'yt', start: at(9), end: at(9, 20) }]);
  });

  test('another app taking the screen ends the visit even when the pause never came', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'yt', 'Main'],
      [EVENT.resumed, at(9, 5), 'chat', 'Inbox'],
      [EVENT.paused, at(9, 8), 'chat', 'Inbox'],
    ]);
    assert.deepEqual(visits, [
      { app: 'yt', start: at(9), end: at(9, 5) },
      { app: 'chat', start: at(9, 5), end: at(9, 8) },
    ]);
  });

  test('screen off ends the visit, and time on the launcher counts for no app', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'launcher', 'Home'],
      [EVENT.resumed, at(9, 1), 'yt', 'Main'],
      [EVENT.screenOff, at(9, 4)],
      [EVENT.paused, at(9, 4, 1), 'yt', 'Main'],
    ]);
    assert.deepEqual(visits, [{ app: 'yt', start: at(9, 1), end: at(9, 4) }]);
  });

  test('a reboot without a shutdown event drops the visit whose end is unknown', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'yt', 'Main'],
      [EVENT.startup, at(13)],
      [EVENT.resumed, at(13, 1), 'chat', 'Inbox'],
      [EVENT.paused, at(13, 2), 'chat', 'Inbox'],
    ]);
    assert.deepEqual(visits, [{ app: 'chat', start: at(13, 1), end: at(13, 2) }]);
  });

  test('the app on screen now counts up to now', () => {
    const { visits } = usage([[EVENT.resumed, at(9), 'pg', 'Main']], at(9, 12));
    assert.deepEqual(visits, [{ app: 'pg', start: at(9), end: at(9, 12) }]);
  });

  test('sub-second flickers are not visits', () => {
    const { visits } = usage([
      [EVENT.resumed, at(9), 'trampoline', 'Main'],
      [EVENT.resumed, at(9, 0, 0.4), 'yt', 'Main'],
      [EVENT.paused, at(9, 1), 'yt', 'Main'],
    ]);
    assert.deepEqual(visits.map((visit) => visit.app), ['yt']);
  });
});

describe('a day', () => {
  test('cuts visits at midnight and spreads them over hours', () => {
    const events: Event[] = [
      [EVENT.resumed, at(-1, 50), 'yt', 'Main'],
      [EVENT.paused, at(0, 20), 'yt', 'Main'],
      [EVENT.keyguardHidden, at(7, 5)],
      [EVENT.resumed, at(7, 50), 'chat', 'Inbox'],
      [EVENT.paused, at(8, 10), 'chat', 'Inbox'],
      [EVENT.keyguardHidden, at(12)],
    ];
    const day = dayStats(usage(events), DAY);
    assert.equal(day.totalMs, 40 * MIN);
    assert.equal(day.hours[0], 20 * MIN);
    assert.equal(day.hours[7], 10 * MIN);
    assert.equal(day.hours[8], 10 * MIN);
    assert.equal(day.unlocks, 2);
    assert.equal(day.firstPickup, at(7, 5));
    assert.deepEqual(
      day.apps.map(({ app, ms, opens }) => ({ app, ms, opens })),
      [
        { app: 'chat', ms: 20 * MIN, opens: 1 },
        { app: 'yt', ms: 20 * MIN, opens: 1 },
      ],
    );
  });

  test('a day before the oldest event is unknown rather than zero', () => {
    const today = usage([[EVENT.resumed, at(9), 'yt', 'Main'], [EVENT.paused, at(9, 5), 'yt', 'Main']]);
    const yesterday = dayRange(new Date(2026, 11, 11));
    assert.equal(dayStats(today, yesterday).hasData, false);
    assert.equal(dayStats(today, DAY).hasData, true);
  });
});

describe('a week', () => {
  test('averages only the days Android has a record of, and never calls today the calmest', () => {
    const ranges = dayRanges(new Date(2026, 11, 12), 7);
    const yesterday = ranges[5];
    const events: Event[] = [
      [EVENT.resumed, yesterday.start + 9 * HOUR, 'yt', 'Main'],
      [EVENT.paused, yesterday.start + 11 * HOUR, 'yt', 'Main'],
      [EVENT.resumed, at(9), 'yt', 'Main'],
      [EVENT.paused, at(9, 30), 'yt', 'Main'],
    ];
    const week = weekStats(usage(events, at(12)), ranges, at(12));
    assert.equal(week.totalMs, 150 * MIN);
    assert.equal(week.averageMs, 75 * MIN);
    assert.equal(week.busiest?.range.start, yesterday.start);
    assert.equal(week.calmest?.range.start, yesterday.start);
  });
});

test('categories put Other last', () => {
  const apps = [
    { app: 'a', ms: 50, opens: 1, longestMs: 50, first: 0, last: 50 },
    { app: 'b', ms: 30, opens: 1, longestMs: 30, first: 0, last: 30 },
    { app: 'c', ms: 10, opens: 1, longestMs: 10, first: 0, last: 10 },
  ];
  const category: Record<string, number> = { b: 4, c: 2 };
  assert.deepEqual(
    categoryTotals(apps, (app) => category[app]),
    [
      { name: 'Social', ms: 30 },
      { name: 'Video', ms: 10 },
      { name: 'Other', ms: 50 },
    ],
  );
});

test('durations read like a clock', () => {
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(20_000), '<1m');
  assert.equal(formatDuration(38 * MIN), '38m');
  assert.equal(formatDuration(4 * HOUR + 32 * MIN), '4h 32m');
});

test('times use the 12-hour clock with AM and PM', () => {
  assert.equal(formatClock(at(0, 5)), '12:05 AM');
  assert.equal(formatClock(at(7, 5)), '7:05 AM');
  assert.equal(formatClock(at(12)), '12:00 PM');
  assert.equal(formatClock(at(22, 41)), '10:41 PM');
  assert.equal(hourTick(0), '12 AM');
  assert.equal(hourTick(18), '6 PM');
  assert.equal(hourLabel(21), '9–10 PM');
  assert.equal(hourLabel(11), '11 AM–12 PM');
  assert.equal(hourLabel(23), '11 PM–12 AM');
});

describe('daily limit', () => {
  test('is under, near within 15 minutes, then over', () => {
    assert.equal(limitStatus(60 * MIN, 120 * MIN).kind, 'under');
    assert.equal(limitStatus(106 * MIN, 120 * MIN).kind, 'near');
    const over = limitStatus(150 * MIN, 120 * MIN);
    assert.equal(over.kind, 'over');
    assert.equal(over.overMs, 30 * MIN);
    assert.equal(over.remainingMs, 0);
    assert.equal(over.percent, 125);
  });

  test('counts days under, the run of days under, and the usual excess', () => {
    const ranges = dayRanges(new Date(2026, 11, 12), 4);
    const minutes = [150, 90, 60, 30];
    const events: Event[] = ranges.flatMap((range, index): Event[] => [
      [EVENT.resumed, range.start + 9 * HOUR, 'yt', 'Main'],
      [EVENT.paused, range.start + 9 * HOUR + minutes[index] * MIN, 'yt', 'Main'],
    ]);
    const days = weekStats(usage(events, at(20)), ranges, at(20)).days;
    assert.deepEqual(limitHistory(days, 120 * MIN, at(20)), {
      daysKnown: 4,
      daysUnder: 3,
      streak: 3,
      averageOverMs: 30 * MIN,
    });
  });
});

describe('habits', () => {
  const events: Event[] = [
    [EVENT.screenOn, at(6, 59)],
    [EVENT.keyguardHidden, at(7)],
    [EVENT.resumed, at(7), 'mail', 'Inbox'],
    [EVENT.paused, at(7, 10), 'mail', 'Inbox'],
    [EVENT.resumed, at(7, 50), 'insta', 'Feed'],
    [EVENT.paused, at(8, 20), 'insta', 'Feed'],
    [EVENT.screenOff, at(8, 20)],
    [EVENT.keyguardHidden, at(12)],
    [EVENT.screenOff, at(12, 0, 20)],
    [EVENT.keyguardHidden, at(23, 10)],
    [EVENT.resumed, at(23, 10), 'yt', 'Main'],
    [EVENT.paused, at(23, 40), 'yt', 'Main'],
    [EVENT.screenOff, at(23, 40)],
  ];
  const all = usage(events);
  const day = dayStats(all, DAY);
  const found = habits(all, day, (app) => app === 'insta' || app === 'yt');

  test('an unlock put away within a minute is a quick check', () => {
    assert.equal(found.quickChecks, 1);
  });

  test('the longest break is the widest gap between visits', () => {
    assert.equal(found.longestBreakMs, 14 * HOUR + 50 * MIN);
  });

  test('late-night use counts 11 PM to 5 AM', () => {
    assert.equal(found.nightMs, 30 * MIN);
  });

  test('a distracting visit of 20 minutes or more is a long scroll', () => {
    assert.deepEqual(
      found.longScrolls.map((visit) => visit.app),
      ['insta', 'yt'],
    );
  });

  test('a limit on distracting apps counts only them', () => {
    const isDistracting = (app: string) => app === 'insta' || app === 'yt';
    assert.equal(limitUsedMs(day, 'all', isDistracting), 70 * MIN);
    assert.equal(limitUsedMs(day, 'distracting', isDistracting), 60 * MIN);
  });

  test('a morning is clean when distraction waits half an hour after the first pickup', () => {
    assert.equal(found.morning?.firstApp, 'mail');
    assert.equal(found.morning?.distraction?.app, 'insta');
    assert.equal(found.morning?.clean, true);
  });
});

test('finished days are kept past Android\'s week, today is not', () => {
  const ranges = dayRanges(new Date(2026, 11, 12), 2);
  const events: Event[] = ranges.flatMap((range): Event[] => [
    [EVENT.resumed, range.start + 9 * HOUR, 'yt', 'Main'],
    [EVENT.paused, range.start + 10 * HOUR, 'yt', 'Main'],
  ]);
  const days = weekStats(usage(events, at(12)), ranges, at(12)).days;
  const kept = rememberDays({ '2026-12-01': { totalMs: 5, unlocks: 1 } }, days, at(12));
  assert.deepEqual(Object.keys(kept), ['2026-12-01', '2026-12-11']);
  assert.equal(kept['2026-12-11'].totalMs, HOUR);
});

test('a goal linked to the limit gets done for calm days and miss as soon as a day goes over', () => {
  const ranges = dayRanges(new Date(2026, 11, 12), 4);
  const minutes = [30, 30, 150, 130];
  const events: Event[] = ranges.flatMap((range, index): Event[] => [
    [EVENT.resumed, range.start + 9 * HOUR, 'yt', 'Main'],
    [EVENT.paused, range.start + 9 * HOUR + minutes[index] * MIN, 'yt', 'Main'],
  ]);
  const days = weekStats(usage(events, at(12)), ranges, at(12)).days;
  const linkedAt = ranges[1].start + HOUR;
  assert.deepEqual(limitCheckIns(days, 120 * MIN, at(12), linkedAt, new Set([dateKeyOf(ranges[2].start)])), [
    { dateKey: '2026-12-10', status: 'done' },
    { dateKey: '2026-12-12', status: 'not_done' },
  ]);
});

test('today under the limit waits for the day to end', () => {
  const day = dayStats(usage([[EVENT.resumed, at(9), 'yt', 'Main'], [EVENT.paused, at(9, 30), 'yt', 'Main']], at(12)), DAY);
  assert.deepEqual(limitCheckIns([day], 120 * MIN, at(12), 0, new Set()), []);
});

test('impact compares goal completion on calmer and busier days, once each side has three', () => {
  const days = Object.fromEntries(
    [60, 70, 80, 200, 210, 220].map((minutes, index) => [`2026-12-0${index + 1}`, { totalMs: minutes * MIN, unlocks: 0 }]),
  );
  const completion = new Map(Object.keys(days).map((key, index) => [key, index < 3 ? 0.8 : 0.4]));
  assert.deepEqual(impact(days, completion, 120 * MIN), {
    calm: { days: 3, percent: 80 },
    busy: { days: 3, percent: 40 },
    splitMs: 120 * MIN,
    byLimit: true,
  });
  assert.equal(impact(days, completion, 65 * MIN), null);
});

test('daily completion counts the goals that existed that day, skipping the limit goal', () => {
  const goals = [
    { id: 'read', cadence: 'daily', createdAt: '2026-12-01T08:00:00' },
    { id: 'run', cadence: 'daily', createdAt: '2026-12-05T08:00:00' },
    { id: 'phone', cadence: 'daily', createdAt: '2026-12-01T08:00:00' },
    { id: 'review', cadence: 'weekly', createdAt: '2026-12-01T08:00:00' },
  ];
  const checkIns = [
    { goalId: 'read', periodKey: '2026-12-04', status: 'done' },
    { goalId: 'read', periodKey: '2026-12-06', status: 'semi_done' },
    { goalId: 'run', periodKey: '2026-12-06', status: 'done' },
    { goalId: 'phone', periodKey: '2026-12-06', status: 'done' },
  ];
  assert.deepEqual(
    [...dailyCompletion(goals, checkIns, ['2026-11-30', '2026-12-04', '2026-12-06'], 'phone')],
    [
      ['2026-12-04', 1],
      ['2026-12-06', 0.75],
    ],
  );
});
