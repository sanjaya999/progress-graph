import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clearOfTags, restingTags } from '../graph.ts';
import { PLOT_BOTTOM, PLOT_TOP, buildTodayGraph, gainLabel, nextTarget, racedGhost } from '../todayGraph.ts';
import type { GraphInput } from '../todayGraph.ts';

const climb = [108, 121, 116, 131, 144, 138, 130, 150, 172, 194, 187, 212, 239, 265, 258, 285, 313, 341, 331, 360, 390, 420, 451, 440, 472, 509, 547, 586, 624, 658];
const ghost = [118, 138, 159, 177, 171, 192, 214, 232, 226, 243, 259, 252, 268, 285, 301, 293, 306, 322, 337, 329, 341, 355, 368, 360, 349, 363, 377, 390, 401, 412];
const graph = (input: Partial<GraphInput> = {}) => buildTodayGraph({ you: climb, ghost: null, range: '30d', width: 390, ...input });

test('the next target is always above, in round steps that grow', () => {
  assert.equal(nextTarget(100), 150);
  assert.equal(nextTarget(149), 150);
  assert.equal(nextTarget(399), 400);
  assert.equal(nextTarget(400), 500);
  assert.equal(nextTarget(658), 700);
  assert.equal(nextTarget(4_999), 5_000);
  assert.equal(nextTarget(5_000), 5_500);
  assert.equal(nextTarget(-30), 0);
  assert.equal(nextTarget(0), 50);
});

test('every curve, line and target stays inside the band', () => {
  const cases: Array<Partial<GraphInput>> = [
    {},
    { ghost },
    { you: climb.map((value) => 200 - value), ghost },
    { you: [100], range: 'all' },
    { you: [100, 100, 100, 100, 100, 100, 100], range: '7d' },
    { you: Array.from({ length: 700 }, (_, day) => 100 + day * 24), range: 'all' },
  ];
  for (const input of cases) {
    const { y, target, levels, paths } = graph(input);
    for (const value of [...(input.you ?? climb), ...(input.ghost ?? []), target, ...levels.map((level) => level.value)]) {
      const at = y(value as number);
      assert.ok(at >= PLOT_TOP - 1e-6 && at <= PLOT_BOTTOM + 1e-6, `${value} at ${at}`);
    }
    for (const path of Object.values(paths)) assert.doesNotMatch(path, /NaN|Infinity/);
  }
});

test('today is at the right end, also when it is the only day', () => {
  const full = graph();
  assert.equal(full.x(29), full.box.right);
  assert.equal(full.x(0), full.box.left);
  const first = graph({ you: [105], range: 'all' });
  assert.equal(first.x(0), first.box.right);
  assert.equal(first.paths.area, '');
});

test('the paper stays calm: few numbers, none on the target, few dates', () => {
  for (const range of ['7d', '30d', '90d', 'all'] as const) {
    const days = { '7d': 7, '30d': 30, '90d': 90, all: 400 }[range];
    const { levels, stops, y, target } = graph({ you: Array.from({ length: days }, (_, day) => 100 + day * 9), range });
    const labelled = levels.filter((level) => level.labelled);
    assert.ok(labelled.length >= 2 && labelled.length <= 5, `${range}: ${labelled.length} numbers`);
    for (const level of labelled) assert.ok(Math.abs(level.y - y(target)) >= 15);
    assert.ok(stops.length <= 7, `${range}: ${stops.length} dates`);
    assert.equal(stops[0].index, days - 1, 'today has a line');
  }
});

test('sticks show who leads each day, and skip days the ghost has no history for', () => {
  const { paths } = graph({ you: [110, 120, 130], ghost: [null, 90, 160], range: '7d' });
  assert.equal(paths.ahead.match(/M/g)?.length, 1);
  assert.equal(paths.behind.match(/M/g)?.length, 1);
});

test('the two tags never touch and stay beside the plot', () => {
  const raced = graph({ ghost });
  for (const [you, other] of [[658, 412], [658, 655], [655, 658], [700, 699], [102, 101]]) {
    const tags = restingTags(raced, you, other);
    assert.ok(Math.abs(tags.you - tags.ghost) >= 42 - 1e-9);
    assert.equal(tags.you < tags.ghost, you >= other, 'the leader is on top');
    assert.ok(Math.min(tags.you, tags.ghost) >= PLOT_TOP - 22 - 1e-9);
    assert.ok(Math.max(tags.you, tags.ghost) <= PLOT_BOTTOM + 1e-9);
  }
  assert.equal(clearOfTags(300, null), true);
  assert.equal(clearOfTags(300, { you: 281, ghost: 100 }), false);
});

test('before the first answer of the day the ghost waits at yesterday', () => {
  const points = [{ index: null }, { index: 110 }, { index: 125 }];
  assert.deepEqual(racedGhost(points, 1, false), [null, 110, 110]);
  assert.deepEqual(racedGhost(points, 1, true), [null, 110, 125]);
  assert.deepEqual(racedGhost(points, 2, false), [null, 110, 125]);
});

test('the change is worded for the range, with a proper minus', () => {
  const format = String;
  assert.equal(gainLabel(558, '30d', null, format), '+558 in 30 days');
  assert.equal(gainLabel(-12, '7d', 'Nov 28', format), '−12 since Nov 28');
  assert.equal(gainLabel(0, '90d', null, format), '+0 in 90 days');
  assert.equal(gainLabel(1840, 'all', 'Nov 28', format), '+1840 all time');
});
