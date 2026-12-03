import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DRAWER_CLOSE_SPRING, DRAWER_OPEN_SPRING, stepDrawer } from '../drawer.ts';
import type { DrawerEvent, DrawerPhase } from '../drawer.ts';

function run(start: DrawerPhase, events: DrawerEvent[]) {
  let phase = start;
  const motions: Array<'in' | 'out'> = [];
  for (const event of events) {
    const step = stepDrawer(phase, event);
    phase = step.phase;
    if (step.motion) motions.push(step.motion);
  }
  return { phase, motions };
}

test('opening from closed slides in once', () => {
  assert.deepEqual(run('closed', ['show', 'show']), { phase: 'open', motions: ['in'] });
});

test('a dismiss slides out, then settles closed', () => {
  assert.deepEqual(run('open', ['dismiss', 'settled']), { phase: 'closed', motions: ['out'] });
});

test('repeated dismisses start one slide-out, so onClose fires once', () => {
  assert.deepEqual(run('open', ['dismiss', 'dismiss', 'dismiss', 'settled', 'dismiss']), {
    phase: 'closed',
    motions: ['out'],
  });
});

test('showing again mid-close reverses into the open drawer', () => {
  assert.deepEqual(run('open', ['dismiss', 'show']), { phase: 'open', motions: ['out', 'in'] });
});

test('a stale settle after reopening leaves the drawer open', () => {
  assert.deepEqual(run('open', ['dismiss', 'show', 'settled']), { phase: 'open', motions: ['out', 'in'] });
});

test('open and close use critically damped zero-bounce springs, closing faster than opening', () => {
  for (const spring of [DRAWER_OPEN_SPRING, DRAWER_CLOSE_SPRING]) {
    assert.equal(spring.overshootClamping, true);
    const zeta = spring.damping / (2 * Math.sqrt(spring.stiffness * spring.mass));
    assert.ok(zeta >= 0.95 && zeta <= 1.15, `expected near-critical damping, got ${zeta}`);
  }
  assert.ok(DRAWER_CLOSE_SPRING.stiffness > DRAWER_OPEN_SPRING.stiffness);
});
