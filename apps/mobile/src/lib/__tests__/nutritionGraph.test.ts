import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { LineGraph } from '../graph.ts';

const { addDays, computeWeightSeries } = await import('@progress-graph/core');
const {
  calorieGraph, calorieHeadline, caloriePoints, inRange, joined, weekOfFood, weightAim, weightGraph, weightHeadline, weightPoints,
} = await import('../nutritionGraph.ts');

const TODAY = '2027-01-01';
const day = (ago: number) => addDays(TODAY, -ago);
const dated = (dateKey: string) => dateKey.slice(5);
const WIDTH = 358;

/** Everything drawn stands on the card, and no path holds a number that is none. */
function sound(graph: LineGraph, values: readonly number[]) {
  const { box, x, y, paths } = graph;
  for (const path of Object.values(paths)) assert.doesNotMatch(path, /NaN|Infinity/);
  values.forEach((value, index) => {
    assert.ok(x(index) >= box.left - 1e-6 && x(index) <= box.right + 1e-6, `${index} at ${x(index)}`);
    assert.ok(y(value) >= box.top - 1e-6 && y(value) <= box.bottom + 1e-6, `${value} at ${y(value)}`);
  });
  for (const line of [graph.target, graph.second]) if (line !== null) assert.ok(y(line) >= box.top - 1e-6 && y(line) <= box.bottom + 1e-6);
  const labels = graph.levels.filter((level) => level.labelled).map((level) => level.y).sort((a, b) => a - b);
  labels.slice(1).forEach((at, index) => assert.ok(at - labels[index] >= 14, 'numbers keep their distance'));
}

// ---- Calories ----

const eating = (calories: (ago: number) => number, days = 90) => Array.from({ length: days }, (_, index) => ({ dateKey: day(days - 1 - index), calories: calories(days - 1 - index) }));

test('a day without food has no dot and never counts as 0; today is not over yet', () => {
  const points = caloriePoints(eating((ago) => (ago === 2 || ago === 3 ? 0 : ago === 0 ? 400 : 1800), 10), TODAY);
  assert.deepEqual(points.map((point) => point.dateKey), [9, 8, 7, 6, 5, 4, 1].map(day));
  assert.ok(points.every((point) => point.average === 1800));
});

test('the average is that of the seven days up to it, also across days without food', () => {
  const points = caloriePoints([{ dateKey: day(20), calories: 1000 }, { dateKey: day(9), calories: 2000 }, { dateKey: day(5), calories: 1400 }, { dateKey: day(2), calories: 1600 }], TODAY);
  assert.deepEqual(points.map((point) => point.average), [1000, 2000, 1700, 1500]);
  assert.deepEqual(weekOfFood(points, day(1)), { average: 1500, days: 2 });
  assert.equal(weekOfFood(points, day(10)), null);
});

test('the headline: this week, last week, a finger, and nothing at all', () => {
  const steady = caloriePoints(eating((ago) => (ago <= 7 ? 1779 : 1785)), TODAY);
  assert.deepEqual(calorieHeadline(steady, null, 1900, TODAY, dated), { figure: '1,779', unit: 'kcal a day, this week', beside: 'same as last week' });
  const less = caloriePoints(eating((ago) => (ago <= 7 ? 1600 : 1900)), TODAY);
  assert.equal(calorieHeadline(less, null, 1900, TODAY, dated).beside, '−300 on last week');
  assert.deepEqual(calorieHeadline(less, 88, 1900, TODAY, dated), { figure: '1,600', unit: 'kcal, 12-31', beside: '300 under your goal' });
  assert.equal(calorieHeadline(less, 0, 1500, TODAY, dated).beside, '400 over your goal');
  assert.equal(calorieHeadline(less, 0, 1900.2, TODAY, dated).beside, 'exactly your goal');
  const began = caloriePoints(eating((ago) => (ago <= 3 ? 1700 : 0)), TODAY);
  assert.equal(calorieHeadline(began, null, 1900, TODAY, dated).beside, '3 of 7 days logged');
  const stopped = caloriePoints(eating((ago) => (ago > 20 ? 2000 : 0)), TODAY);
  assert.deepEqual(calorieHeadline(stopped, null, 1900, TODAY, dated), { figure: '2,000', unit: 'kcal a day, 7 days', beside: 'up to 12-11' });
  assert.equal(calorieHeadline([], null, 1900, TODAY, dated).figure, '—');
});

test('a range is counted back from the last day there is, and older days join in front', () => {
  const points = caloriePoints(eating((ago) => (ago > 20 ? 2000 : 0)), TODAY);
  assert.equal(inRange(points, '30d').length, 30);
  assert.equal(inRange(points, '30d').at(-1)?.dateKey, day(21));
  assert.equal(inRange(points, 'all').length, points.length);
  assert.deepEqual(inRange([], '90d'), []);
  const all = [{ dateKey: day(200), calories: 1 }, { dateKey: day(50), calories: 2 }];
  assert.deepEqual(joined([{ dateKey: day(50), calories: 9 }], all), [all[0], { dateKey: day(50), calories: 9 }]);
  assert.deepEqual(joined([], all), all);
  assert.equal(joined([{ dateKey: day(50), calories: 9 }], null).length, 1);
});

test('the calories graph holds for every kind of history', () => {
  const histories = {
    steady: eating((ago) => 1780 + Math.round(Math.sin(ago * 1.7) * 220)),
    gaps: eating((ago) => (ago % 5 === 0 || (ago > 30 && ago < 50) ? 0 : 1700 + ago)),
    one: eating((ago) => (ago === 1 ? 1500 : 0)),
    flat: eating(() => 1900),
    feast: eating((ago) => (ago === 9 ? 9400 : 1800)),
    years: eating((ago) => 1500 + (ago % 700), 1500),
  };
  for (const [name, days] of Object.entries(histories)) {
    for (const range of ['30d', '90d', 'all'] as const) {
      for (const burn of [null, 2350, 1910]) {
        const drawn = calorieGraph(inRange(caloriePoints(days, TODAY), range), { goal: 1900, burn, width: WIDTH });
        assert.ok(drawn, name);
        sound(drawn.graph, drawn.values);
        sound(drawn.graph, drawn.points.map((point) => point.value));
      }
    }
  }
  assert.equal(calorieGraph([], { goal: 1900, burn: 2350, width: WIDTH }), null);
});

test('a goal at what you burn shares one line, so their words never cover each other', () => {
  const points = inRange(caloriePoints(eating((ago) => 1780 + (ago % 7) * 60), TODAY), '30d');
  const far = calorieGraph(points, { goal: 1900, burn: 2350, width: WIDTH });
  assert.equal(far?.together, false);
  assert.equal(far?.graph.second, 2350);
  for (const burn of [1900, 1910, 1890]) {
    const near = calorieGraph(points, { goal: 1900, burn, width: WIDTH });
    assert.equal(near?.together, true);
    assert.equal(near?.graph.second, null);
  }
});

// ---- Weight ----

const weighing = (kg: (ago: number) => number | null, days = 90) =>
  weightPoints(computeWeightSeries(Array.from({ length: days }, (_, index) => days - 1 - index).flatMap((ago) => {
    const weightKg = kg(ago);
    return weightKg === null ? [] : [{ dateKey: day(ago), weightKg }];
  }), 10_000));
const losing = weighing((ago) => 72.55 + ago * 0.074);

test('the headline of the weight, in kg and lb', () => {
  const head = weightHeadline(losing, null, 'kg', dated);
  assert.deepEqual(head, { figure: '72.8', unit: 'kg, 7-day average', beside: '−0.5 since last week' });
  assert.deepEqual(weightHeadline(losing, null, 'lb', dated), { figure: '160.4', unit: 'lb, 7-day average', beside: '−1.2 since last week' });
  assert.match(weightHeadline(losing, 3, 'kg', dated).beside, /^weighed \d\d\.\d$/);
  assert.equal(weightHeadline(weighing((ago) => (ago === 4 ? 70 : null)), null, 'kg', dated).beside, 'first weigh-in');
  assert.equal(weightHeadline(weighing((ago) => (ago < 3 ? 70 : null)), null, 'kg', dated).beside, '3 weigh-ins so far');
  assert.equal(weightHeadline(weighing((ago) => (ago === 0 || ago === 40 ? 70 : null)), null, 'kg', dated).beside, 'same as on 11-22');
  assert.equal(weightHeadline([], null, 'kg', dated).figure, '—');
});

test('a date only when the weight heads to its target, and soon enough', () => {
  const aim = (targetWeightKg: number, startWeightKg = 78, points = losing) => weightAim(points, { startWeightKg, targetWeightKg }, TODAY, 'kg', dated);
  const toward = aim(70);
  assert.ok(toward.forecast && toward.forecast.dateKey > TODAY);
  assert.equal(toward.sentence, `2.8 kg to go, around ${dated(toward.forecast.dateKey)}`);
  assert.equal(toward.progress, '65% from 78 kg · −0.5 kg a week');
  assert.equal(aim(70, 72.5).progress, 'from 72.5 kg · −0.5 kg a week');
  const away = aim(76, 72);
  assert.equal(away.forecast, null);
  assert.equal(away.sentence, '3.2 kg to go');
  assert.equal(aim(50).forecast, null, 'further away than half a year');
  assert.equal(aim(73).sentence, 'Target reached');
  assert.equal(aim(73).forecast, null);
  assert.equal(aim(losing.at(-1)!.average).sentence, 'Target reached');
  assert.equal(aim(72.5, 72.5).sentence, 'Holding your target');
  assert.equal(aim(75, 75).sentence, '2.2 kg off your target');
  assert.equal(aim(70, 78, weighing((ago) => (ago < 3 ? 73 - ago * 0.1 : null))).forecast, null, 'three weigh-ins are too few');
  assert.equal(aim(70, 78, []).sentence, 'Your target');
  assert.equal(aim(70, 78, weighing((ago) => (ago > 40 ? 72 + ago * 0.07 : null))).forecast, null, 'an old trend says nothing');
});

test('the weight graph holds with the target above, below and at the weight, in both units', () => {
  const histories = {
    losing,
    gaps: weighing((ago) => (ago % 9 < 3 ? 80 + ago * 0.03 : null)),
    one: weighing((ago) => (ago === 12 ? 70 : null)),
    flat: weighing(() => 70),
    years: weighing((ago) => 70 + Math.sin(ago / 90) * 6, 1200),
  };
  for (const [name, points] of Object.entries(histories)) {
    for (const range of ['30d', '90d', 'all'] as const) {
      for (const targetKg of [null, 55, 70, 72.8, 95]) {
        for (const unit of ['kg', 'lb'] as const) {
          const aim = targetKg === null ? null : weightAim(points, { startWeightKg: 78, targetWeightKg: targetKg }, TODAY, unit, dated);
          const drawn = weightGraph(inRange(points, range), { targetKg, forecastDays: aim?.forecast?.days ?? null, unit, width: WIDTH });
          assert.ok(drawn, name);
          sound(drawn.graph, drawn.values);
          assert.equal(Boolean(drawn.graph.end), Boolean(aim?.forecast));
        }
      }
    }
  }
});
