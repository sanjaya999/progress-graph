import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { addDays } from '../../../../../packages/core/src/periods.ts';
import { againstGoal, dated, dayFigures, dayWord, goalWord, inThousands, isCalm, isNarrowCard, keptWords, minutesWord, monthHeadline, paceClock, raceDay, raceGraph, raceHeadline, raceSentence, shortBeside, shortDay, stepFacts, stepMonth, stepWeek, walkTime, weekRace, withLive } from '../walk/view.ts';
import type { StepDays } from '../walk/view.ts';
import { WALK_FORMAT_VERSION } from '../walk/types.ts';
import type { WalkRecord } from '../walk/types.ts';

const FRIDAY = '2027-01-01';
const SUNDAY = '2027-01-03';
/** The thirty days of the approved picture, the last one today. */
const COUNTS = [6240, 7120, 9870, 5310, 5480, 7350, 8110, 9020, 6650, 10240, 14870, 5920, 7480, 8640, 6210, 8260, 9930, 12380, 7110, 8050, 8940, 7320, 5700, 10240, 6890, 6180, 10310, 8420, 9240, 5960];
const until = (today: string, counts: readonly number[]): StepDays => Object.fromEntries(counts.map((steps, index) => [addDays(today, index - counts.length + 1), steps]));
const DAYS = until(FRIDAY, COUNTS);

describe('a day', () => {
  test('against the goal', () => {
    assert.deepEqual(againstGoal(5960, 8000), { percent: 75, level: 0.745, isFull: false, left: 2040 });
    assert.deepEqual(againstGoal(8610, 8000), { percent: 108, level: 1, isFull: true, left: 0 });
    assert.deepEqual(againstGoal(100, 0), { percent: 0, level: 0, isFull: false, left: 0 });
  });

  test('in words', () => {
    assert.deepEqual([FRIDAY, '2026-12-31', '2026-12-29', '2026-08-02'].map((key) => dayWord(key, FRIDAY)), ['Today', 'Yesterday', 'Tuesday, Dec 29', 'Sunday, Aug 2, 2026']);
    assert.equal(dated('2026-12-05'), 'Dec 5');
    assert.deepEqual([500, 8000, 7500, 56000].map(inThousands), ['500', '8k', '7.5k', '56k']);
  });

  const walk = (more: Partial<WalkRecord>): WalkRecord => ({
    version: WALK_FORMAT_VERSION, id: 'a', title: 'Morning walk', startedAt: 0, endedAt: 1, dateKey: FRIDAY, source: 'app', sourceApp: null, externalId: null, distanceM: 1_780, movingMs: 1_260_000, elapsedMs: 1_300_000, avgPaceSecPerKm: 708,
    elevationGainM: 0, elevationLossM: 0, steps: 2_367, stepsCounted: true, caloriesKcal: 65, weightKg: 72.5, routeEncoded: null, updatedAt: 0, deletedAt: null, ...more,
  });
  const days = { steps: { [FRIDAY]: 5960 }, distanceM: { [FRIDAY]: 4_440 } };

  test('counts a step in a walk once, and a ride not at all', () => {
    const feed = [walk({}), walk({ id: 'r', distanceM: 5_280, movingMs: 1_250_000, steps: 412, caloriesKcal: 300 }), walk({ id: 'old', dateKey: '2026-12-31' }), walk({ id: 'gone', deletedAt: 9 })];
    const figures = dayFigures(FRIDAY, days, feed, 72.5);
    assert.deepEqual([figures.steps, figures.distanceM, figures.movingMs], [5960, 4_440, 1_260_000]);
    assert.ok(figures.caloriesKcal! > 150 && figures.caloriesKcal! < 175, String(figures.caloriesKcal));
    assert.equal(dayFigures(FRIDAY, days, feed, null).caloriesKcal, null);
    assert.deepEqual(dayFigures('2026-12-20', days, feed, 70), { steps: 0, distanceM: 0, movingMs: 0, caloriesKcal: 0 });
  });

  test('grows with the walk that is being recorded, by what the count did not hold yet', () => {
    const day = dayFigures(FRIDAY, days, [walk({})], 72.5);
    const live = { steps: 1_717, distanceM: 1_290, movingMs: 918_000 };
    assert.equal(withLive(day, null), day);
    assert.deepEqual([withLive(day, live).steps, withLive(day, live).distanceM, withLive(day, live).movingMs], [7677, 5_730, 2_178_000]);
    assert.equal(withLive(day, live, { steps: 1_700, distanceM: 1_280 }).steps, 5977);
    assert.equal(withLive(day, live, { steps: 1_800, distanceM: 1_400 }).steps, 5960, 'never less');
  });
});

describe('the week', () => {
  test('goes from Monday to Sunday, like the leaderboard', () => {
    const week = stepWeek(DAYS, FRIDAY);
    assert.deepEqual(week.map(({ dateKey }) => dateKey), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    assert.deepEqual(week.map(({ steps }) => steps), [6180, 10310, 8420, 9240, 5960, null, null]);
    assert.deepEqual(week.map(({ isAhead }) => isAhead), [false, false, false, false, false, true, true]);
    assert.equal(stepWeek(DAYS, SUNDAY)[0].dateKey, '2026-12-28');
    assert.equal(stepWeek(DAYS, '2027-01-04')[0].dateKey, '2027-01-04');
  });

  test('is a race against the one before, with an honest forecast', () => {
    const race = weekRace(DAYS, 8000, FRIDAY);
    assert.equal(race.total, 40_110);
    assert.deepEqual(raceHeadline(race, null), { figure: '40,110', unit: 'steps this week', beside: '2,990 ahead of last week' });
    assert.deepEqual(raceHeadline(race, 1), { figure: '16,490', unit: 'steps by Tuesday', beside: '1,330 ahead of last week' });
    assert.deepEqual(raceHeadline(race, 6), raceHeadline(race, null), 'no day that is still to come');
    assert.equal(raceSentence(race), '15,890 to go, likely on Sunday');
    assert.ok(race.end! > 56_000 && race.end! < 62_000, String(race.end));
  });

  test('without enough days says what is left and no day', () => {
    const race = weekRace(until(FRIDAY, [9000, 9000, 9000, 4000]), 8000, FRIDAY);
    assert.equal(race.end, null);
    assert.equal(raceSentence(race), '25,000 to go');
    assert.equal(weekRace(until(FRIDAY, [9000, 9000, 9000, 9000, 4000]), 8000, FRIDAY).reach, 'on Sunday');
  });

  test('a pace too slow for the goal promises nothing', () => {
    const race = weekRace(until(FRIDAY, Array.from({ length: 20 }, () => 3000)), 8000, FRIDAY);
    assert.equal(race.reach, null);
    assert.ok(race.end! < race.aim);
    assert.equal(raceSentence(race), '41,000 to go');
  });

  test('on Sunday nothing is ahead, and a goal that was reached is past', () => {
    const counts = [...COUNTS.slice(0, -1), 8310, 12_460, 1_240];
    const days = until(SUNDAY, counts);
    const race = weekRace(days, 8000, SUNDAY);
    assert.equal(race.end, null);
    assert.equal(raceSentence(race), '160 past 56,000');
    assert.equal(isCalm(days, 8000, SUNDAY), true, 'a quiet Sunday');
    assert.equal(isCalm({ ...days, [SUNDAY]: 8000 }, 8000, SUNDAY), false);
    assert.equal(isCalm(DAYS, 8000, FRIDAY), false);
  });

  test('behind, level, and the first week', () => {
    assert.match(raceHeadline(weekRace({ ...DAYS, [FRIDAY]: 100 }, 8000, FRIDAY), null).beside, /^2,870 behind last week$/);
    const same = until(FRIDAY, Array.from({ length: 12 }, () => 5000));
    assert.equal(raceHeadline(weekRace(same, 8000, FRIDAY), null).beside, 'level with last week');
    assert.equal(raceHeadline(weekRace({}, 8000, FRIDAY), null).beside, 'starts today');
    assert.equal(raceHeadline(weekRace({ [FRIDAY]: 900 }, 8000, FRIDAY), null).beside, 'your first week here');
  });
});

describe('the week’s graph', () => {
  const box = { left: 14, right: 304, top: 140, bottom: 352, numbers: 314 };
  test('has everything inside its card, for any goal', () => {
    for (const [days, goal] of [[DAYS, 8000], [DAYS, 500], [DAYS, 100_000], [{}, 8000], [until(FRIDAY, Array.from({ length: 30 }, () => 60_000)), 8000]] as const) {
      const race = weekRace(days, goal, FRIDAY);
      const graph = raceGraph(race, box);
      for (const path of [graph.paths.until(4), graph.paths.before, graph.paths.ahead, graph.paths.aim, graph.paths.after(1)]) {
        assert.ok(!path.includes('NaN'), path);
        for (const [, x, y] of path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) assert.ok(Number(x) >= 0 && Number(x) <= 304 && Number(y) >= 139 && Number(y) <= 352, `${x} ${y} with goal ${goal}`);
      }
      assert.ok(graph.levels.length >= 2 && graph.levels.length <= 6, `${graph.levels.length} levels for ${goal}`);
    }
  });

  test('ends on the day that runs, and the finger stays there', () => {
    const graph = raceGraph(weekRace(DAYS, 8000, FRIDAY), box);
    assert.equal(graph.paths.until(4).match(/L/g)!.length, 5);
    assert.equal(graph.paths.after(4), '');
    assert.equal(raceDay(graph.x(2), box, 4), 2);
    assert.equal(raceDay(300, box, 4), 4);
    assert.equal(raceDay(0, box, 4), 0);
  });
});

describe('thirty days', () => {
  test('average of the finished days that are known, and the best weekday', () => {
    const month = stepMonth(DAYS, FRIDAY);
    assert.equal(month.values.length, 30);
    assert.equal(Math.round(month.average), Math.round(COUNTS.slice(0, 29).reduce((a, b) => a + b, 0) / 29));
    assert.deepEqual(monthHeadline(month, 8000, null), { figure: '8,189', unit: 'steps a day, 30 days', beside: 'Saturday is your best day' });
    assert.deepEqual(monthHeadline(month, 8000, 29), { figure: '5,960', unit: 'steps so far today', beside: '2,040 to go' });
    assert.deepEqual(monthHeadline(month, 8000, 10), { figure: '14,870', unit: 'steps, Sunday, Dec 13', beside: 'goal reached' });
    assert.equal(monthHeadline(month, 8000, 28).beside, 'goal reached');
    assert.equal(monthHeadline(month, 8000, 25).beside, '1,820 short');
  });

  test('a day that is not known does not pull the average down', () => {
    assert.equal(stepMonth({ '2026-12-30': 9000, '2026-12-31': 7000, [FRIDAY]: 10 }, FRIDAY).average, 8000);
    assert.equal(stepMonth({ [FRIDAY]: 1200 }, FRIDAY).average, 1200);
    assert.deepEqual(monthHeadline(stepMonth({}, FRIDAY), 8000, null), { figure: '0', unit: 'steps a day, 30 days', beside: 'starts today' });
  });

  test('the facts', () => {
    assert.deepEqual(stepFacts(DAYS, 8000, FRIDAY), [
      { name: 'Streak', value: '3 days', sub: 'without today' }, { name: 'Most in a day', value: '14,870', sub: 'Dec 13' }, { name: 'Goal reached', value: '15 days', sub: 'of the last 30' },
    ]);
    assert.deepEqual(stepFacts({ ...DAYS, [FRIDAY]: 20_000 }, 8000, FRIDAY).map(({ value, sub }) => `${value}, ${sub}`), ['4 days, today included', '20,000, today', '16 days, of the last 30']);
    assert.deepEqual(stepFacts({}, 8000, FRIDAY).map(({ value, sub }) => `${value}, ${sub}`), ['0 days, reach your goal', '0, so far', '0 days, of the last 30']);
  });
});

test('short words on a narrow phone', () => {
  assert.deepEqual([[288, 1], [328, 1], [328, 1.3], [358, 1.3], [288, 0.85]].map(([width, text]) => isNarrowCard(width, text)), [true, false, true, false, true]);
  assert.equal(shortBeside('Sunday is your best day', true), 'best on Sunday');
  assert.deepEqual(['2,500 behind last week', '2,990 ahead of last week', '0:23 quicker than usual', 'level with last week', 'starts today'].map((words) => shortBeside(words, true)), ['2,500 behind', '2,990 ahead', '0:23 quicker', 'level', 'starts today']);
  assert.equal(shortBeside('2,500 behind last week', false), '2,500 behind last week');
  assert.deepEqual(['Wednesday, Dec 30', 'Today', 'Yesterday'].map((words) => shortDay(words, true)), ['Wed, Dec 30', 'Today', 'Yesterday']);
});

test('words while walking', () => {
  assert.deepEqual([711, 659.6, null, 0, 4000, Infinity].map(paceClock), ['11:51', '11:00', '–', '–', '–', '–']);
  assert.deepEqual([goalWord(7677, 8000), goalWord(8000, 8000), goalWord(0, 0)], ['323 to goal', 'goal reached', '']);
});

test('time, and a walk that was kept', () => {
  assert.deepEqual([0, 1_260_000, 3_900_000].map(minutesWord), ['0 min', '21 min', '1h 5m']);
  assert.deepEqual([1_260_000, 3_900_000].map(walkTime), [{ value: '21', unit: 'min' }, { value: '1:05', unit: 'hours' }]);
  const kept = { distanceM: 1_180, movingMs: 842_000 };
  assert.equal(keptWords({ ...kept, closedBy: 'phone' }), 'The phone closed the app. 1.18 km and 14 min are safe.');
  assert.equal(keptWords({ ...kept, closedBy: 'crash', interruptedByReboot: true }), 'The phone restarted. 1.18 km and 14 min are safe.');
  assert.equal(keptWords({ ...kept, closedBy: null }), '1.18 km and 14 min are safe.');
});
