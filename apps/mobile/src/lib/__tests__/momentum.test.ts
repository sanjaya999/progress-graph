import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MomentumPoint } from '@progress-graph/core';

const { addDays } = await import('@progress-graph/core');
const { axisNumber, bigTarget, gainText, momentumHeadline, momentumOf, paceText, targetSentence, weeklyPace } = await import('../momentum.ts');

const TODAY = '2027-01-01';
const dated = (dateKey: string) => dateKey.slice(5);

/** Days that gained these points, the last of them today; null for a day on which nothing was scored. */
function days(gains: ReadonlyArray<number | null>): MomentumPoint[] {
  let index = 100;
  return gains.map((gain, at) => {
    index += gain ?? 0;
    return {
      periodKey: addDays(TODAY, at + 1 - gains.length), label: '', index, delta: gain ?? 0, completionRate: gain === null ? null : 50,
      doneCount: 0, semiDoneCount: 0, notDoneCount: 0, pendingCount: 0, totalWeight: gain === null ? 0 : 10, earnedWeight: 5,
    };
  });
}
const steady = (count: number, gain: number) => days(Array.from({ length: count }, () => gain));

test('the target is the next big round number', () => {
  assert.deepEqual([100, 208, 245, 658, 961, 1160, 2040, 4900, 5000].map(bigTarget), [250, 250, 500, 1000, 1000, 1500, 2500, 6000, 6000]);
  assert.deepEqual([96, 60, 0, -400].map(bigTarget), [100, 100, 100, 100], 'below the start, back to it');
  for (let index = 97; index < 60_000; index += 37) {
    const target = bigTarget(index);
    assert.ok(target > index, `${index} to ${target}`);
  }
});

test('every range says the same pace and date, as only the last five weeks count', () => {
  const recent = days([...Array.from({ length: 60 }, () => -2), ...Array.from({ length: 30 }, () => 18)]);
  const month = days(Array.from({ length: 30 }, () => 18));
  const [short, long] = [momentumOf({ points: month, recent, unsent: 0, width: 358 }), momentumOf({ points: recent, recent, unsent: 0, width: 358 })];
  assert.equal(short.values.at(-1), 640);
  assert.equal(short.target, 1000);
  assert.equal(short.pace, long.pace);
  assert.equal(short.week, 126);
  // 360 more at a little under 18 a day.
  assert.ok(short.reaches! > addDays(TODAY, 19) && short.reaches! < addDays(TODAY, 30), short.reaches!);
  assert.equal(short.graph.end !== null, true);
});

test('no date without four scored days, when it goes the other way, or when it is too far off', () => {
  const of = (points: MomentumPoint[]) => momentumOf({ points, recent: points, unsent: 0, width: 358 });
  assert.equal(of(days([...Array.from({ length: 27 }, () => null), 20, 20, 20])).reaches, null);
  assert.ok(of(days([...Array.from({ length: 26 }, () => null), 20, 20, 20, 20])).reaches);
  assert.equal(of(steady(30, -3)).reaches, null);
  assert.equal(of(steady(30, 1)).reaches, '2027-05-01', '120 more at 1 a day, the last date that is said');
  assert.equal(of(steady(29, 1)).reaches, null, 'a day further');
  assert.equal(of(steady(30, 2)).reaches, '2027-02-15', '90 more at 2 a day');
  assert.equal(of(days(Array.from({ length: 30 }, (_, at) => at % 2))).reaches, null);
});

test('below the start the way back to 100 is the target', () => {
  const points = days([-40, -40, 10, 10, 10, 10, 10]);
  const view = momentumOf({ points, recent: points, unsent: 0, width: 358 });
  assert.equal(view.target, 100);
  assert.match(targetSentence(view, dated, 400, 15), /^30 more to reach 100/);
});

test('answers that were not sent yet count, as on Today', () => {
  const points = steady(30, 10);
  const view = momentumOf({ points, recent: points, unsent: 8, width: 358 });
  assert.equal(view.values.at(-1), 408);
  assert.equal(view.week, 78);
  assert.equal(points.at(-1)!.index, 400, 'the points stay as they were');
  assert.equal(momentumHeadline(view, points, null, dated).figure, '408');
});

test('the headline at rest and under a finger', () => {
  const points = days([...Array.from({ length: 28 }, () => 5), null, -3]);
  const view = momentumOf({ points, recent: points, unsent: 0, width: 358 });
  assert.deepEqual(momentumHeadline(view, points, null, dated), { figure: '237', unit: 'momentum', beside: '+22 since last week' });
  assert.deepEqual(momentumHeadline(view, points, 29, dated), momentumHeadline(view, points, null, dated));
  assert.deepEqual(momentumHeadline(view, points, 0, dated), { figure: '105', unit: '12-03', beside: '+5 that day' });
  assert.equal(momentumHeadline(view, points, 28, dated).beside, 'nothing scored');
  const first = days([...Array.from({ length: 29 }, () => null), 12]);
  assert.equal(momentumHeadline(momentumOf({ points: first, recent: first, unsent: 0, width: 358 }), first, null, dated).beside, '+12 so far');
});

test('the pace in words', () => {
  assert.equal(Math.round(weeklyPace(steady(30, 5), TODAY)!), 35);
  assert.equal(weeklyPace(steady(3, 5), TODAY), null);
  assert.deepEqual([129.2, -40, 0.3, null].map(paceText), ['About 129 more every week lately', 'About 40 less every week lately', 'Flat lately', 'A pace shows after 4 scored days']);
  assert.deepEqual([gainText([100, 658], '30d'), gainText([88], '90d'), gainText([100], '7d'), gainText([1940], 'all'), gainText([100], 'all')], ['+558 in 30 days', '−12 in 90 days', 'No change in 7 days', '+1,840 all time', 'No change so far']);
});

test('the sentence fits beside the number of the target', () => {
  const view = { target: 1000, values: [658], reaches: '2027-01-20' };
  assert.equal(targetSentence(view, dated, 400, 15), '342 more to reach 1,000, around 01-20');
  assert.equal(targetSentence(view, dated, 250, 15), '342 more to 1,000, around 01-20');
  assert.equal(targetSentence(view, dated, 180, 14), '342 more, around 01-20');
  assert.equal(targetSentence({ ...view, reaches: null }, dated, 250, 15), '342 more to reach 1,000');
});

test('numbers beside the plot stay short', () => {
  assert.deepEqual([0, 250, 9_000, 10_000, 15_000, 12_500, 120_000, -400].map(axisNumber), ['0', '250', '9,000', '10k', '15k', '12.5k', '120k', '−400']);
});

test('the graph holds for a first day, one range and a long life, on every width', () => {
  const lives = { first: steady(1, 20), month: steady(30, 7), down: steady(90, -4), long: days(Array.from({ length: 900 }, (_, at) => (at % 5 ? 9 : -12))), still: days([0, 0, 0]) };
  for (const [name, points] of Object.entries(lives)) {
    for (const width of [288, 328, 358, 379]) {
      const { graph, values, target } = momentumOf({ points, recent: points.slice(-90), unsent: 0, width });
      for (const path of Object.values(graph.paths)) assert.doesNotMatch(path, /NaN|Infinity/, name);
      values.forEach((value, index) => {
        assert.ok(graph.x(index) >= graph.box.left - 1e-6 && graph.x(index) <= graph.box.right + 1e-6);
        assert.ok(graph.y(value) >= graph.box.top - 1e-6 && graph.y(value) <= graph.box.bottom + 1e-6, `${name}: ${value}`);
      });
      assert.ok(graph.y(target) >= graph.box.top - 1e-6);
    }
  }
});
