import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildBarGraph,
  buildLineGraph,
  cardBox,
  climbScale,
  daysApart,
  forecastOf,
  ghostOn,
  nextRound,
  roundScale,
  slopePerDay,
} from '../graph.ts';
import type { GraphEntry, LineGraph, LineGraphInput } from '../graph.ts';

const box = cardBox(358);
const LIFTS = [1, 2, 5, 10, 20, 50];
const TODAY = '2026-12-29';
/** One entry every `every` days up to `last`, oldest first. */
const entries = (values: number[], { every = 3, last = TODAY } = {}): GraphEntry[] =>
  values.map((value, index) => ({
    value,
    dateKey: new Date(Date.parse(`${last}T00:00:00Z`) - (values.length - 1 - index) * every * 86_400_000).toISOString().slice(0, 10),
  }));
const sound = ({ paths }: Pick<LineGraph, 'paths'>) => {
  for (const [name, path] of Object.entries(paths)) assert.doesNotMatch(path, /NaN|Infinity/, name);
};

test('a climb has its target at the top and few round steps', () => {
  assert.deepEqual(climbScale([63, 70, 76], 80, LIFTS, 5.2), { low: 60, high: 80, levels: [60, 65, 70, 75, 80] });
  const over = climbScale([63, 92], 80, LIFTS, 5.2);
  assert.equal(over.high, 92, 'a curve above the target stays on the paper');
  const flat = climbScale([80], 80, LIFTS, 5.2);
  assert.ok(flat.high > flat.low);
});

test('other graphs have round edges around everything on them', () => {
  assert.deepEqual(roundScale([74.9, 72.3, 70], [0.5, 1, 2, 5]), { low: 70, high: 75, levels: [70, 71, 72, 73, 74, 75] });
  assert.deepEqual(roundScale([1560, 2055, 2350, 1900], [100, 200, 250, 500]), { low: 1400, high: 2400, levels: [1400, 1600, 1800, 2000, 2200, 2400] });
  assert.deepEqual(roundScale([70, 70], [0.5, 1]), { low: 69.5, high: 70.5, levels: [69.5, 70, 70.5] });
  assert.deepEqual(roundScale([70.1, 70.4], [0.1, 0.5]).levels, [70.1, 70.2, 70.3, 70.4]);
});

test('the next round weight is never one that is all but reached', () => {
  assert.equal(nextRound(76, 5), 80);
  assert.equal(nextRound(77, 5), 80);
  assert.equal(nextRound(78, 5), 85);
  assert.equal(nextRound(80, 5), 85);
  assert.equal(nextRound(167.5, 10), 180);
});

test('days are counted over months, years and daylight saving', () => {
  assert.equal(daysApart('2026-12-29', '2027-01-27'), 29);
  assert.equal(daysApart('2026-03-28', '2026-03-30'), 2);
  assert.equal(daysApart('2026-12-29', '2026-12-29'), 0);
});

test('the trend is the straight line through the entries', () => {
  assert.ok(Math.abs(slopePerDay([{ day: 0, value: 10 }, { day: 2, value: 14 }, { day: 5, value: 20 }])! - 2) < 1e-9);
  assert.equal(slopePerDay([{ day: 3, value: 10 }, { day: 3, value: 14 }]), null);
});

test('a forecast follows the line to the target and names its day', () => {
  // 0.5 a day from 76 to 80.
  const climb = entries([70, 71.5, 73, 74.5, 76]);
  assert.deepEqual(forecastOf(climb, 80, TODAY, { within: 120 }), { days: 8, dateKey: '2027-01-06' });
  const fall = entries([74, 73.7, 73.4, 73.1, 72.8]);
  assert.deepEqual(forecastOf(fall, 70, TODAY, { within: 180 }), { days: 28, dateKey: '2027-01-26' });
});

test('there is no date without a reason for one', () => {
  const none = (list: GraphEntry[], target: number, within = 120) => assert.equal(forecastOf(list, target, TODAY, { within }), null);
  none([], 80);
  none(entries([70, 72, 74]), 80);
  none(entries([76, 75, 74, 73]), 80);
  none(entries([76, 76, 76, 76]), 80);
  none(entries([70, 72, 74, 80]), 80);
  none(entries([76, 76.01, 76.02, 76.03]), 80);
  // Four entries, but the older two are out of the five weeks.
  none(entries([60, 62, 75, 76], { every: 20 }), 80);
  // Nothing for two months, and a day that is already over.
  none(entries([70, 72, 74, 76], { last: '2026-10-20' }), 80);
  none(entries([70, 72, 74, 76, 79.9], { last: '2026-12-20' }), 80);
});

test('the ghost holds its last entry, and nothing before its first', () => {
  const before = [{ day: 2, value: 60 }, { day: 9, value: 62 }, { day: 20, value: 61 }];
  assert.deepEqual(ghostOn([0, 2, 8, 9, 30], before), [null, 60, 60, 62, 61]);
  assert.deepEqual(ghostOn([0, 5], []), [null, null]);
});

test('entries stand where their days are, and the forecast goes on from there', () => {
  const graph = buildLineGraph({ box, values: [63, 70, 76], days: [0, 10, 28], scale: climbScale([63, 70, 76], 80, LIFTS, 5.2), target: 80, forecastDays: 28 });
  sound(graph);
  assert.equal(graph.x(0), box.left);
  assert.equal(graph.x(2), (box.left + box.right) / 2, 'as many days ahead as behind');
  assert.ok(graph.x(1) - graph.x(0) < graph.x(2) - graph.x(1));
  assert.deepEqual(graph.end, { x: box.right, y: box.top, labelled: true });
  assert.ok(graph.paths.forecast.endsWith(`L${box.right} ${box.top}`));
  assert.equal(graph.nearest(graph.x(1) + 4), 1);
  assert.equal(graph.nearest(box.right), 2, 'a finger on the forecast holds the last entry');
  assert.equal(graph.nearest(-50), 0);
});

test('numbers give way to the target and the second line', () => {
  const values = [1800, 1820, 1780];
  const { levels } = buildLineGraph({ box, values, scale: roundScale([...values, 1900, 2350], [100, 200, 250, 500]), target: 1900, second: 2350 });
  assert.deepEqual(levels.filter((level) => level.labelled).map((level) => level.value), [1600, 1800, 2000, 2200]);
});

test('every level has its number, unless the graph is sparse', () => {
  const values = [60, 66, 71, 76, 84];
  const numbers = (sparse: boolean) =>
    buildLineGraph({ box, values, scale: climbScale(values, 85, LIFTS, 5.2), sparse }).levels.filter((level) => level.labelled).map((level) => level.value);
  assert.deepEqual(numbers(false), [60, 65, 70, 75, 80, 85]);
  assert.deepEqual(numbers(true), [65, 75, 85]);
});

test('dates never touch, and the newest goes first', () => {
  for (const count of [1, 2, 5, 30, 200]) {
    for (const forecastDays of [null, 3, 60]) {
      const values = Array.from({ length: count }, (_, index) => 60 + (index % 9));
      const graph = buildLineGraph({ box, values, scale: climbScale(values, 75, LIFTS, 5.2), target: 75, forecastDays });
      sound(graph);
      const labels = [...graph.stops, ...(graph.end ? [graph.end] : [])].filter((stop) => stop.labelled).map((stop) => stop.x).sort((a, b) => a - b);
      for (let index = 1; index < labels.length; index++) assert.ok(labels[index] - labels[index - 1] > 50);
      if (forecastDays === null) assert.ok(graph.stops[0].labelled, `${count} entries: the newest has its date`);
    }
  }
});

test('one entry is a dot at the right, with no area and no trouble', () => {
  const only: Partial<LineGraphInput> = { values: [76], days: [0] };
  const graph = buildLineGraph({ box, scale: climbScale([76], 80, LIFTS, 5.2), target: 80, ...only } as LineGraphInput);
  sound(graph);
  assert.equal(graph.x(0), box.right);
  assert.equal(graph.paths.area, '');
  assert.equal(graph.paths.forecast, '');
  const twice = buildLineGraph({ box, values: [76, 77], days: [0, 0], scale: climbScale([76, 77], 80, LIFTS, 5.2) });
  sound(twice);
});

test('dots are dropped when there are many entries, and single days show as loose ones', () => {
  const many = Array.from({ length: 60 }, (_, index) => 60 + index / 5);
  const graph = (input: Partial<LineGraphInput>) => buildLineGraph({ box, values: many, scale: roundScale(many, LIFTS), ...input });
  assert.equal(graph({}).paths.dots, '');
  assert.equal(graph({ values: many.slice(0, 20) }).paths.dots.match(/M/g)?.length, 20);
  assert.equal(graph({ singles: many.map((value, index) => (index % 2 ? value : null)) }).paths.singles.match(/M/g)?.length, 30);
});

test('bars stand on zero, and the forecast is a taller bar around the last', () => {
  const weeks = [6200, 7900, 9200, 8500, 10600, 11200, 9900, 12500, 13100, 12300, 14040, 11380];
  const graph = buildBarGraph({ box: cardBox(358, { top: 124, bottom: 328 }), values: weeks, target: 14040, forecast: 17500, steps: [1000, 2000, 5000, 10_000, 20_000] });
  assert.deepEqual(graph.levels.map((level) => level.value), [0, 5000, 10_000, 15_000]);
  assert.equal(graph.levels[0].y, 328);
  assert.equal(graph.bars.length, 12);
  assert.ok(graph.y(17_500) >= 124);
  assert.notEqual(graph.paths.forecast, '');
  for (const path of [...graph.bars, ...Object.values(graph.paths)]) assert.doesNotMatch(path, /NaN|Infinity/);
});

test('bars without anything in them, and a forecast that is already reached', () => {
  const graph = buildBarGraph({ box, values: [0, 0, 0], steps: [1000, 2000], forecast: 0 });
  assert.deepEqual(graph.bars, ['', '', '']);
  assert.equal(graph.paths.forecast, '');
  assert.deepEqual(graph.levels.map((level) => level.value), [0, 1000]);
  const one = buildBarGraph({ box, values: [400], steps: [1000], target: 300, forecast: 200 });
  assert.equal(one.paths.forecast, '');
  assert.equal(one.stops.length, 1);
});

test('bars of a percent: the whole way up, only across lines, and wider gaps', () => {
  const plain = buildBarGraph({ box, values: [86, 91], steps: [25] });
  const graph = buildBarGraph({ box, values: [86, 91], steps: [25], high: 100, posts: false, bar: { gap: 5, round: 10 } });
  assert.equal(graph.y(100), box.top);
  assert.deepEqual(graph.levels.map((level) => level.value), [0, 25, 50, 75, 100]);
  assert.match(plain.paths.paper, /V/);
  assert.doesNotMatch(graph.paths.paper, /V/);
  assert.match(graph.bars[0], new RegExp(`^M${box.left + 5} `));
});
