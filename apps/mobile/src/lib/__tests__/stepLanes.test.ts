import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gapToNext, laneOf, lanesAtHome } from '../stepBoard/lanes.ts';

const row = (name: string, steps: number, rank: number, isMe = false) => ({ name, steps, rank, isMe });
const WEEK = [row('Mira', 46_380, 1), row('You', 40_110, 2, true), row('Juno', 33_940, 3), row('Pell', 21_450, 4), row('Tomo', 12_080, 5)];

test('the longest lane leaves room for its number, and a short one keeps its face', () => {
  for (const width of [262, 302, 330, 420]) {
    const lanes = WEEK.map((one) => laneOf(one, 46_380, width));
    assert.equal(lanes[0].width, width - 78);
    assert.ok(lanes.every((lane, index) => index === 0 || lane.width <= lanes[index - 1].width));
  }
  assert.equal(laneOf(row('Nobody', 0, 9), 46_380, 330).width, 44);
  assert.equal(laneOf(row('Nobody', 0, 1), 0, 330).width, 44, 'a week without any steps');
});

test('a name that does not fit stands beside its lane', () => {
  assert.equal(laneOf(WEEK[0], 46_380, 330).isInside, true);
  assert.equal(laneOf(WEEK[4], 46_380, 330).isInside, false);
  assert.equal(laneOf(row('Jonathan Alexander Parkinson', 46_380, 1), 46_380, 330).isInside, false);
});

test('the reader is always among the rows on the Walk page', () => {
  assert.deepEqual(lanesAtHome(WEEK).map(({ name }) => name), ['Mira', 'You', 'Juno']);
  const last = WEEK.map((one) => ({ ...one, isMe: one.name === 'Tomo' }));
  assert.deepEqual(lanesAtHome(last).map(({ name }) => name), ['Mira', 'You', 'Tomo']);
  assert.deepEqual(lanesAtHome([WEEK[1]]), [WEEK[1]]);
});

test('the distance to the next one', () => {
  assert.equal(gapToNext(WEEK), '6,270 behind Mira');
  assert.equal(gapToNext([row('You', 50_000, 1, true), ...WEEK.slice(2)]), '16,060 ahead of Juno');
  assert.equal(gapToNext([row('Mira', 9, 1), row('You', 9, 1, true)]), 'level with Mira');
  assert.equal(gapToNext([WEEK[1]]), 'nobody else yet');
  assert.equal(gapToNext([WEEK[0]]), '');
});
