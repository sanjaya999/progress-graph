import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHAPES, levelOf } from '../shapes.ts';

const reaches = (path: string) =>
  path.slice(1, -1).split('L').map((point) => Math.hypot(...(point.split(' ').map(Number) as [number, number])));
/** Places on the way round that stand further out than both their neighbours. */
const bumps = (path: string) => {
  const around = reaches(path);
  return around.filter((reach, index) => reach > around.at(index - 1)! + 0.02 && reach > around[(index + 1) % around.length] + 0.02).length;
};

test('each shape fills its box and keeps inside it', () => {
  for (const shape of [SHAPES.sun, SHAPES.clover]) {
    const around = reaches(shape);
    assert.ok(Math.max(...around) <= 49.1 && Math.max(...around) >= 48.9);
    assert.ok(Math.min(...around) > 40, 'the waves stay shallow, so the words fit');
    assert.doesNotMatch(shape, /NaN/);
  }
});

test('complete has twelve waves, in progress six', () => {
  assert.equal(bumps(SHAPES.sun), 12);
  assert.equal(bumps(SHAPES.clover), 6);
});

test('a badge is as full as what is done', () => {
  assert.equal(levelOf(3, 5), 0.6);
  assert.equal(levelOf(0, 0), 0);
  assert.equal(levelOf(7, 5), 1);
  assert.equal(levelOf(-1, 5), 0);
});
