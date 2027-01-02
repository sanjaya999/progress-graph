import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gapToNext, lanesAtHome, shareOf } from '../stepBoard/lanes.ts';

const row = (name: string, steps: number, rank: number, isMe = false) => ({ name, steps, rank, isMe });
const WEEK = [row('Mira', 46_380, 1), row('You', 40_110, 2, true), row('Juno', 33_940, 3), row('Pell', 21_450, 4), row('Tomo', 12_080, 5)];

test('a bar is as long as its part of the first one', () => {
  assert.equal(shareOf(46_380, 46_380), 1);
  assert.equal(shareOf(23_190, 46_380), 0.5);
  assert.equal(shareOf(0, 46_380), 0);
  assert.equal(shareOf(0, 0), 0, 'a week without any steps');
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
