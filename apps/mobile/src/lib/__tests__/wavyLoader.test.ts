import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CYCLE_MS, arcAt, arcPath, ease, geometry, trackPath } from '../wavyLoader.ts';

const numbers = (path: string) => path.match(/-?\d+(\.\d+)?/g)!.map(Number);

test('easing runs from 0 to 1 and is clamped', () => {
  assert.equal(ease(-1), 0);
  assert.equal(ease(0), 0);
  assert.equal(ease(0.5), 0.5);
  assert.equal(ease(1), 1);
  assert.equal(ease(2), 1);
});

test('the arc grows to about three quarters, then shrinks back, every cycle', () => {
  assert.equal(Math.round(arcAt(0).sweep), 12);
  assert.equal(Math.round(arcAt(CYCLE_MS / 2).sweep), 270);
  assert.equal(Math.round(arcAt(CYCLE_MS - 1).sweep), 12);
  for (let t = 0; t < CYCLE_MS * 3; t += 17) {
    const { sweep, start } = arcAt(t);
    assert.ok(sweep >= 11.9 && sweep <= 270.1, `sweep ${sweep}`);
    assert.ok(start >= 0 && start < 360);
  }
});

test('the arc never jumps between frames', () => {
  let last = arcAt(0);
  for (let t = 8; t < CYCLE_MS * 3; t += 8) {
    const next = arcAt(t);
    const startMove = (((next.start - last.start) % 360) + 360) % 360;
    const endMove = (((next.start + next.sweep - last.start - last.sweep) % 360) + 360) % 360;
    assert.ok(startMove < 20 && endMove < 20, `jump at ${t}: ${startMove} ${endMove}`);
    last = next;
  }
});

test('wavy and track paths stay inside the box', () => {
  const g = geometry(48);
  for (let t = 0; t < CYCLE_MS * 2; t += 29) {
    const arc = arcAt(t);
    for (const n of numbers(arcPath(arc, g))) assert.ok(n >= 0 && n <= 48, `${n}`);
    const track = trackPath(arc, g);
    if (track) {
      const [, , ...rest] = numbers(track);
      assert.ok(rest.every((n) => n >= 0 && n <= 48));
    }
  }
});

test('the wave has Material proportions at 48 and goes flat when small', () => {
  assert.deepEqual(geometry(48), { size: 48, stroke: 4, amplitude: 1.6, wavelength: 15 });
  assert.equal(geometry(28).amplitude, 0);
});

test('the track disappears when the arc nearly closes the circle', () => {
  assert.equal(trackPath({ start: 0, sweep: 330, phase: 0 }, geometry(48)), '');
  assert.ok(trackPath({ start: 0, sweep: 90, phase: 0 }, geometry(48)).startsWith('M'));
});
