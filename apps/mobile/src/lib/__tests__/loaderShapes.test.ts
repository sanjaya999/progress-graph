import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SAMPLES, SHAPE_RADII, STEP_MS, frameAt, framePath, spring } from '../loaderShapes.ts';

test('every shape is sampled at the same angles and fits the unit circle', () => {
  assert.equal(SHAPE_RADII.length, 7);
  for (const radii of SHAPE_RADII) {
    assert.equal(radii.length, SAMPLES);
    assert.equal(Math.max(...radii), 1);
    assert.ok(Math.min(...radii) > 0.4, 'no shape pinches to the centre');
  }
});

test('the spring starts at 0, overshoots a little and lands on 1', () => {
  assert.equal(spring(0), 0);
  assert.equal(spring(1), 1);
  const peak = Math.max(...Array.from({ length: 101 }, (_, i) => spring(i / 100)));
  assert.ok(peak > 1 && peak < 1.25, `peak ${peak}`);
});

test('frames step through the shapes in order and wrap', () => {
  assert.deepEqual([frameAt(0).from, frameAt(0).to], [0, 1]);
  assert.deepEqual([frameAt(STEP_MS * 6 + 10).from, frameAt(STEP_MS * 6 + 10).to], [6, 0]);
  assert.equal(frameAt(STEP_MS * 0.99).mix, 1);
});

test('paths stay inside their box even at the overshoot', () => {
  for (let t = 0; t < STEP_MS * 7; t += 37) {
    const numbers = framePath(frameAt(t), 48).match(/-?\d+(\.\d+)?/g)!.map(Number);
    assert.equal(numbers.length, SAMPLES * 2);
    for (const n of numbers) assert.ok(n >= 0 && n <= 48, `${n} at ${t} ms`);
  }
});
