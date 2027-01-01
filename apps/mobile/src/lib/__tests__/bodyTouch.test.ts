import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BODIES } from '../body.ts';
import { muscleAt, outlinesOf } from '../bodyTouch.ts';

const views = Object.entries(BODIES).flatMap(([name, body]) => [[`${name} front`, body.front], [`${name} back`, body.back]] as const);

test('a path becomes its closed outlines', () => {
  const [square, curve] = outlinesOf('M0 0L10 0L10 10L0 10ZM0 0Q10 0 10 10Z');
  assert.deepEqual(square, [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.deepEqual(curve.at(-1), [10, 10]);
  assert.equal(curve.length, 5);
});

test('the spot of every muscle is on that muscle, also where two meet', () => {
  for (const [name, view] of views) for (const part of view.parts) assert.equal(muscleAt(view, ...part.spot), part.muscle, `${name} ${part.muscle}`);
});

test('a finger just beside a muscle still finds it, one beside the body finds nothing', () => {
  const view = BODIES.man.back;
  assert.equal(muscleAt(view, 5, 20), null);
  assert.equal(muscleAt(view, 110, 30), null);
  const calves = view.parts.find((part) => part.muscle === 'calves')!;
  const edge = Math.min(...outlinesOf(calves.path).flat().filter(([, y]) => Math.abs(y - calves.spot[1]) < 4).map(([x]) => x));
  assert.equal(muscleAt(view, edge - 4, calves.spot[1]), 'calves');
});
