import assert from 'node:assert/strict';
import { test } from 'node:test';

import { slidTo, slidePath } from '../slidePath.ts';

const three = [0, 1, 2].map((index) => ({ left: index * 100, right: index * 100 + 100 }));

test('it rests exactly on each place and is longer in between', () => {
  const { at, left, right } = slidePath(three, 18);
  three.forEach((stop, index) => {
    const found = at.indexOf(index);
    assert.deepEqual([left[found], right[found]], [stop.left, stop.right]);
  });
  const half = at.indexOf(0.5);
  assert.deepEqual([left[half], right[half]], [41, 159]);
});

test('positions only rise, and the edges never go back', () => {
  const { at, left, right } = slidePath(three, 18);
  for (let index = 1; index < at.length; index++) {
    assert.ok(at[index] > at[index - 1]);
    assert.ok(right[index] >= right[index - 1] && left[index] >= left[index - 1] - 1e-9);
  }
});

test('places of different lengths, and a single one', () => {
  const { at, left, right } = slidePath([{ left: 0, right: 40 }, { left: 64, right: 160 }], 0);
  const half = at.indexOf(0.5);
  assert.deepEqual([left[half], right[half]], [32, 100]);
  assert.deepEqual(slidePath([{ left: 3, right: 9 }], 20), { at: [0, 1], left: [3, 3], right: [9, 9] });
});

test('a finger moves it by its own distance and never past the ends', () => {
  assert.equal(slidTo(1, 50, 100, 3), 1.5);
  assert.equal(slidTo(1, -400, 100, 3), 0);
  assert.equal(slidTo(1, 400, 100, 3), 2);
});
