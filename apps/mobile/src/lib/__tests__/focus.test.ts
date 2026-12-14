import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  DEFAULT_BEDTIME,
  completed,
  countdown,
  focusMinutesByDay,
  focusTotals,
  inBedtime,
  isShielded,
  minuteLabel,
  minuteToTime,
  setShielded,
  timeToMinute,
  weekStart,
} from '../focus.ts';

const MIN = 60_000;
/** A local time in December 2026; the 14th is a Monday. */
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const session = (start: number, minutes: number, plannedMinutes = minutes) => ({
  start,
  end: start + minutes * MIN,
  plannedMs: plannedMinutes * MIN,
});

describe('focus history', () => {
  test('a session that ran its length is completed; one ended early is not', () => {
    assert.equal(completed(session(at(16, 9), 25)), true);
    assert.equal(completed(session(at(16, 9), 10, 25)), false);
  });

  test('minutes per day add up sessions and floor the total', () => {
    const minutes = focusMinutesByDay([
      session(at(16, 9), 25),
      { start: at(16, 14), end: at(16, 14) + 44.9 * MIN, plannedMs: 45 * MIN },
      session(at(17, 8), 90),
    ]);
    assert.deepEqual(minutes, { '2026-12-16': 69, '2026-12-17': 90 });
  });

  test('a session across midnight counts on both days', () => {
    assert.deepEqual(focusMinutesByDay([session(at(16, 23, 40), 45)]), { '2026-12-16': 20, '2026-12-17': 25 });
  });

  test('the week starts on Monday at local midnight', () => {
    assert.equal(weekStart(at(16, 15)), at(14, 0));
    assert.equal(weekStart(at(14, 0)), at(14, 0));
    // Sunday belongs to the week that started six days before.
    assert.equal(weekStart(at(20, 23)), at(14, 0));
  });

  test('today and this week, with a running session cut at now', () => {
    const now = at(16, 10);
    const sessions = [
      session(at(13, 9), 60), // Sunday: last week
      session(at(14, 9), 45), // Monday
      session(at(16, 9), 25), // today
      { start: at(16, 9, 50), end: now, plannedMs: 45 * MIN }, // running
    ];
    const totals = focusTotals(sessions, now);
    assert.equal(totals.todayMs, 35 * MIN);
    assert.equal(totals.weekMs, 80 * MIN);
  });
});

describe('bedtime', () => {
  test('a window across midnight covers late night and early morning', () => {
    assert.equal(inBedtime(DEFAULT_BEDTIME, at(16, 23)), true);
    assert.equal(inBedtime(DEFAULT_BEDTIME, at(16, 2)), true);
    assert.equal(inBedtime(DEFAULT_BEDTIME, at(16, 5, 59)), true);
    assert.equal(inBedtime(DEFAULT_BEDTIME, at(16, 6)), false);
    assert.equal(inBedtime(DEFAULT_BEDTIME, at(16, 22, 59)), false);
  });

  test('a window inside one day, and equal ends that make none', () => {
    const nap = { enabled: true, startMinute: 13 * 60, endMinute: 14 * 60 };
    assert.equal(inBedtime(nap, at(16, 13, 30)), true);
    assert.equal(inBedtime(nap, at(16, 14)), false);
    assert.equal(inBedtime({ ...nap, endMinute: 13 * 60 }, at(16, 13)), false);
  });

  test('times read and write on the 12-hour clock', () => {
    assert.equal(minuteLabel(23 * 60), '11:00 PM');
    assert.equal(minuteLabel(6 * 60 + 30), '6:30 AM');
    assert.equal(minuteLabel(0), '12:00 AM');
    assert.equal(minuteLabel(12 * 60), '12:00 PM');
    assert.equal(minuteToTime(6 * 60 + 5), '06:05');
    assert.equal(timeToMinute('23:15'), 23 * 60 + 15);
  });
});

describe('paused apps', () => {
  const none = { added: [], removed: [] };

  test('distracting categories are paused by default', () => {
    assert.equal(isShielded('com.game', 0, none), true);
    assert.equal(isShielded('com.video', 2, none), true);
    assert.equal(isShielded('com.social', 4, none), true);
    assert.equal(isShielded('com.maps', 6, none), false);
    assert.equal(isShielded('com.unknown', undefined, none), false);
  });

  test('added and removed apps override the default', () => {
    const list = { added: ['com.browser'], removed: ['com.social'] };
    assert.equal(isShielded('com.browser', 7, list), true);
    assert.equal(isShielded('com.social', 4, list), false);
  });

  test('toggling keeps only departures from the default', () => {
    let list = setShielded({ added: [], removed: [] }, 'com.browser', 7, true);
    assert.deepEqual(list, { added: ['com.browser'], removed: [] });
    list = setShielded(list, 'com.social', 4, false);
    assert.deepEqual(list, { added: ['com.browser'], removed: ['com.social'] });
    list = setShielded(list, 'com.browser', 7, false);
    list = setShielded(list, 'com.social', 4, true);
    assert.deepEqual(list, { added: [], removed: [] });
  });
});

test('countdown shows minutes and seconds, with hours past an hour', () => {
  const now = at(16, 9);
  assert.equal(countdown(now + 25 * MIN, now), '25:00');
  assert.equal(countdown(now + 61_500, now), '1:02');
  assert.equal(countdown(now + 90 * MIN, now), '1:30:00');
  assert.equal(countdown(now - 1, now), '0:00');
});
