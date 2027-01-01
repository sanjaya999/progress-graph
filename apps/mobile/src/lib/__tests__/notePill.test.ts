import assert from 'node:assert/strict';
import { test } from 'node:test';

import { draggedTo, nearestSide, pillPath } from '../notePill.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test('the pill fills one side at rest and is 30 dp longer halfway', () => {
  const { scroll, left, right } = pillPath(342, 167);
  const middle = (scroll.length - 1) / 2;
  near(left[0], 0);
  near(right[0], 167);
  near(scroll[middle], 171);
  near(right[middle] - left[middle], 197);
  near(left[middle], 83.5 - 15);
  near(left.at(-1)!, 167);
  near(right.at(-1)!, 334);
});

test('the pill only moves forward and stays inside the switch', () => {
  const { scroll, left, right } = pillPath(342, 167);
  for (let index = 1; index < scroll.length; index++) {
    assert.ok(scroll[index] > scroll[index - 1]);
    assert.ok(left[index] >= left[index - 1], `left at ${index}`);
    assert.ok(right[index] >= right[index - 1], `right at ${index}`);
    assert.ok(left[index] >= 0 && right[index] <= 334 + 1e-6);
  }
});

test('dragging the switch moves the pages as far as its pill, within both ends', () => {
  assert.equal(draggedTo(0, 167, 342, 167), 342);
  assert.equal(draggedTo(342, -83.5, 342, 167), 171);
  assert.equal(draggedTo(0, -40, 342, 167), 0);
  assert.equal(draggedTo(342, 40, 342, 167), 342);
});

test('the nearer side wins', () => {
  assert.equal(nearestSide(0, 342), 0);
  assert.equal(nearestSide(170, 342), 0);
  assert.equal(nearestSide(171, 342), 1);
  assert.equal(nearestSide(342, 342), 1);
});
