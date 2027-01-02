import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CheckIn, Goal } from '@progress-graph/core';

const { addDays, computeMomentumAndScores, computeOutcomeDistribution, computeWeekdayPattern } = await import('@progress-graph/core');
const {
  bodyText, countsText, factsOf, figuresOf, isPerfect, knows, outcomesOf, percentText, periodBounds, periodName, pointsText, signedCount, weekdayGraph, weekdayHeadline, weekdaysOf, wholeShares, writtenOf,
} = await import('../analyticsView.ts');

/** A Friday. */
const TODAY = '2027-01-01';
const ago = (days: number) => addDays(TODAY, -days);

type Status = 'done' | 'semi_done' | 'not_done';
/** What the server says about goals of these weights, answered by `answer(goal, days ago)` since `since` days ago. */
function life(weights: number[], since: number, answer: (goal: number, daysAgo: number) => Status | null, range: '30d' | '90d' = '90d') {
  const goals: Goal[] = weights.map((weight, index) => ({ id: `g${index}`, title: `Goal ${index}`, category: 'General', cadence: 'daily', weight, createdAt: `${ago(since)}T08:00:00.000Z`, archivedAt: null }) as Goal);
  const checkIns: CheckIn[] = [];
  for (let day = since; day >= 0; day--) {
    goals.forEach((goal, index) => {
      const status = answer(index, day);
      if (status) checkIns.push({ goalId: goal.id!, periodKey: ago(day), status, createdAt: `${ago(day)}T20:00:00.000Z` } as CheckIn);
    });
  }
  const { points, summary } = computeMomentumAndScores({ goals, checkIns, endDateKey: TODAY, range });
  return { points, summary, pattern: computeWeekdayPattern(points), outcomes: computeOutcomeDistribution(points) };
}

test('numbers in words', () => {
  assert.deepEqual([null, 0, 74.4, 99.7, 100].map(percentText), ['—', '0%', '74%', '99%', '100%']);
  assert.ok(isPerfect(100) && !isPerfect(99.7) && !isPerfect(null));
  assert.deepEqual([27, -12.4, 0.3, 1204].map(signedCount), ['+27', '−12', '0', '+1,204']);
  assert.deepEqual([27, 1, -1, 0].map(pointsText), ['+27 points', '+1 point', '−1 point', '0 points']);
});

test('the facts are those of the map: average, streak and perfect days', () => {
  // The last month does everything, the month before half of it.
  const { points, summary } = life([5, 5], 89, (goal, day) => (day < 30 || goal === 0 ? 'done' : 'not_done'));
  const [average, streak, perfect] = factsOf(points, { current: 35, best: 35 });
  assert.equal(average.value, `${Math.round(summary.avgCompletionRate)}%`, 'the same average as the server says');
  assert.equal(average.sub, '+50 this month');
  assert.deepEqual(streak, { name: 'Streak', value: '35 days', sub: 'your best yet' });
  assert.deepEqual(perfect, { name: 'Perfect days', value: '30', sub: 'in 90 days' });
  assert.equal(factsOf(points, { current: 1, best: 40 })[1].value, '1 day');
  assert.equal(factsOf(points, { current: 1, best: 40 })[1].sub, 'best was 40');
});

test('the facts of an empty account, and of its first day', () => {
  const empty = life([], 0, () => null);
  assert.deepEqual(factsOf(empty.points, { current: 0, best: 0 }).map(({ value, sub }) => [value, sub]), [['—', 'no score yet'], ['0 days', 'none yet'], ['0', 'in 90 days']]);
  assert.equal(factsOf(empty.points, null)[1].value, '—');
  const first = life([5, 5], 0, () => 'done');
  assert.deepEqual(factsOf(first.points, { current: 1, best: 1 }).map(({ value, sub }) => [value, sub]), [['100%', 'from 1 day'], ['1 day', 'your best yet'], ['1', 'in 90 days']]);
});

test('a chosen day or week, and how the server is asked about it', () => {
  assert.deepEqual(periodBounds({ mode: 'day', dateKey: ago(12) }, TODAY), { start: '2026-12-20', end: '2026-12-20', asOf: '2026-12-21' });
  assert.deepEqual(periodBounds({ mode: 'week', dateKey: ago(12) }, TODAY), { start: '2026-12-14', end: '2026-12-20', asOf: '2026-12-21' });
  assert.equal(periodBounds({ mode: 'day', dateKey: TODAY }, TODAY).asOf, TODAY);
  assert.equal(periodBounds({ mode: 'week', dateKey: TODAY }, TODAY).asOf, TODAY, 'never a day to come');
  const named = (mode: 'day' | 'week', dateKey: string) => periodName({ mode, dateKey }, TODAY);
  assert.equal(named('day', TODAY), 'Today');
  assert.equal(named('day', ago(12)), 'Sunday, Dec 20');
  assert.equal(named('week', ago(12)), 'Dec 14 to Dec 20');
  assert.equal(named('week', ago(2)), 'This week');
  assert.equal(named('day', '2025-06-03'), 'Tuesday, Jun 3, 2025');
  assert.equal(named('week', '2025-06-03'), 'Jun 2 to Jun 8, 2025');
});

test('a week adds up its days, weighted, and stops at today', () => {
  const { points } = life([8, 2], 40, (goal, day) => (day === 0 ? null : goal === 0 ? 'done' : day % 2 ? 'semi_done' : 'not_done'));
  const day = figuresOf(points, periodBounds({ mode: 'day', dateKey: ago(13) }, TODAY));
  assert.deepEqual([day.score, day.points, day.done, day.semi, day.missed, day.open], [90, 8, 1, 1, 0, 0]);
  const week = figuresOf(points, periodBounds({ mode: 'week', dateKey: ago(12) }, TODAY));
  assert.equal(week.days.length, 7);
  assert.equal(week.done, 7);
  assert.equal(week.semi + week.missed, 7);
  assert.equal(week.score, ((7 * 8 + week.semi) * 100) / 70);
  const now = figuresOf(points, periodBounds({ mode: 'week', dateKey: TODAY }, TODAY));
  assert.deepEqual(now.days.map((one) => one.dateKey), [ago(4), ago(3), ago(2), ago(1), TODAY]);
  assert.equal(now.open, 2);
  assert.equal(figuresOf(points, periodBounds({ mode: 'day', dateKey: ago(80) }, TODAY)).score, null);
});

test('the server is asked only about days or notes that are not here', () => {
  const { points } = life([5], 89, () => 'done');
  const bounds = (mode: 'day' | 'week', days: number) => periodBounds({ mode, dateKey: ago(days) }, TODAY);
  const note = (days: number) => ({ dateKey: ago(days), content: 'x' });
  const few = { points, dailyNotes: [note(0), note(30)] };
  assert.deepEqual(knows(few, bounds('day', 80)), { days: true, notes: true }, 'fewer than the most: no older ones');
  assert.deepEqual(knows(few, bounds('day', 90)), { days: false, notes: false });
  assert.deepEqual(knows(few, bounds('week', 89)), { days: false, notes: false }, 'the map cuts its first week');
  const full = { points, dailyNotes: Array.from({ length: 14 }, (_, index) => note(index)) };
  assert.deepEqual(knows(full, bounds('day', 13)), { days: true, notes: true });
  assert.deepEqual(knows(full, bounds('day', 14)), { days: true, notes: false });
  assert.deepEqual(knows({ points: [], dailyNotes: [] }, bounds('day', 0)), { days: false, notes: false });
});

test('food and weight of a day or week, in the unit chosen', () => {
  const answer = {
    nutritionTrend: [{ dateKey: ago(13), calories: 1800 }, { dateKey: ago(12), calories: 2054 }, { dateKey: ago(11), calories: 0 }],
    weightSeries: [{ dateKey: ago(14), weightKg: 73.6 }, { dateKey: ago(12), weightKg: 73.3 }],
  };
  const text = (mode: 'day' | 'week', days: number, unit: 'kg' | 'lb' = 'kg') => bodyText(answer, mode, periodBounds({ mode, dateKey: ago(days) }, TODAY), unit);
  assert.equal(text('day', 12), '2,054 kcal, 73.3 kg');
  assert.equal(text('week', 12), 'Average 1,927 kcal, 73.3 kg');
  assert.equal(text('day', 14, 'lb'), '162.3 lb');
  assert.equal(text('day', 11), '', 'a day without food says nothing');
});

test('what was written, with the score of its day', () => {
  const { points } = life([5], 40, () => 'done');
  const notes = [
    { dateKey: TODAY, content: ' A good day. ', gratitude: null },
    { dateKey: ago(1), content: '   ', gratitude: '' },
    { dateKey: ago(2), content: '', gratitude: 'Soup' },
    { dateKey: ago(200), content: 'Long ago' },
  ];
  assert.deepEqual(writtenOf(notes, points), [
    { dateKey: TODAY, text: 'A good day.', thanks: '', score: 100 },
    { dateKey: ago(2), text: '', thanks: 'Soup', score: 100 },
    { dateKey: ago(200), text: 'Long ago', thanks: '', score: null },
  ]);
  assert.deepEqual(writtenOf(notes, points, periodBounds({ mode: 'day', dateKey: ago(2) }, TODAY)).map((one) => one.thanks), ['Soup']);
});

test('shares are whole percents that add up to 100', () => {
  assert.deepEqual(wholeShares([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(wholeShares([85.4, 3.5, 11.1]), [85, 4, 11]);
  assert.deepEqual(wholeShares([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(wholeShares([5, 0, 0]), [100, 0, 0]);
  for (let a = 1; a < 40; a += 3) assert.equal(wholeShares([a, 7, 3]).reduce((sum, part) => sum + part), 100);
});

test('how it went is counted by weight, as the server does', () => {
  const { outcomes, summary } = life([8, 2], 40, (goal) => (goal ? 'not_done' : 'done'));
  assert.deepEqual(outcomesOf(outcomes), { done: 80, semi: 0, missed: 20 });
  assert.equal(outcomesOf(life([], 0, () => null).outcomes), null);
  assert.equal(outcomesOf(undefined), null, 'an old server');
  const daily = { ...summary.cadenceBreakdown.daily, doneCount: 1212, semiDoneCount: 9, notDoneCount: 27, delta: 558 };
  assert.equal(countsText(daily), '1,212 done, 9 semi, 27 missed, +558 points');
  assert.match(countsText({ ...daily, pendingCount: 3 }), /, 3 open, /);
});

test('weekdays: the best, the hardest, and the one that costs the most', () => {
  // Wednesdays miss the heavy goal.
  const wednesday = (day: number) => new Date(`${ago(day)}T00:00:00Z`).getUTCDay() === 3;
  const friday = (day: number) => new Date(`${ago(day)}T00:00:00Z`).getUTCDay() === 5;
  const { points, pattern, summary } = life([8, 2], 89, (goal, day) => (goal === 0 ? (wednesday(day) ? 'not_done' : 'done') : friday(day) ? 'done' : 'semi_done'), '30d');
  const view = weekdaysOf(pattern, points)!;
  assert.deepEqual(view.days.map((day) => day.name), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
  assert.equal(view.best, 4);
  assert.equal(view.hardest, 2);
  assert.equal(view.average, summary.avgCompletionRate);
  // Both halves of the 8, and the 2 of the semi.
  assert.deepEqual(view.costs, { name: 'Wednesday', points: 18 });
  assert.deepEqual(weekdayHeadline(view, null), { figure: '100%', unit: 'Friday', beside: 'your best day' });
  assert.deepEqual(weekdayHeadline(view, 2), { figure: '10%', unit: `Wednesday, ${view.days[2].samples} days`, beside: 'your hardest day' });
  assert.match(weekdayHeadline(view, 0).beside, /^\+\d+ against your average$/);

  const graph = weekdayGraph(view, 358);
  assert.equal(graph.y(100), 134);
  assert.equal(graph.y(0), 324);
  assert.deepEqual(graph.levels.map((level) => level.value), [0, 25, 50, 75, 100]);
  assert.equal(graph.stops.length, 7);
  for (const path of [...graph.bars, ...Object.values(graph.paths)]) assert.doesNotMatch(path, /NaN|Infinity/);
});

test('weekdays with one day, without a difference, and without anything', () => {
  const one = life([5], 0, () => 'done');
  const view = weekdaysOf(one.pattern, one.points)!;
  assert.deepEqual(weekdayHeadline(view, null), { figure: '100%', unit: 'Friday', beside: 'the only day so far' });
  assert.deepEqual(weekdayHeadline(view, 0), { figure: '—', unit: 'Monday', beside: 'nothing scored' });
  assert.equal(view.costs, null);
  assert.equal(weekdayGraph(view, 288).bars.filter(Boolean).length, 1);
  const same = life([5], 29, () => 'done');
  assert.equal(weekdayHeadline(weekdaysOf(same.pattern, same.points)!, null).beside, 'the same every day');
  const empty = life([], 0, () => null);
  assert.equal(weekdaysOf(empty.pattern, empty.points), null);
});
