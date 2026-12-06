import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DRAWER_CLOSE_SPRING,
  DRAWER_EDGE_INSET,
  DRAWER_OPEN_SPRING,
  shouldClaimDrawerDrag,
  shouldDismissDrag,
  stepDrawer,
} from '../drawer.ts';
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

test('a short drag or slow release springs back open', () => {
  assert.equal(shouldDismissDrag(0, 0, 800), false);
  assert.equal(shouldDismissDrag(100, 0.2, 800), false);
  assert.equal(shouldDismissDrag(20, 2, 800), false);
});

test('pulling past a quarter of a short sheet dismisses it', () => {
  assert.equal(shouldDismissDrag(76, 0, 300), true);
  assert.equal(shouldDismissDrag(74, 0, 300), false);
});

test('tall sheets dismiss past 120px instead of a quarter of their height', () => {
  assert.equal(shouldDismissDrag(121, 0, 900), true);
  assert.equal(shouldDismissDrag(119, 0, 900), false);
});

test('a downward flick dismisses once it has moved past the slop', () => {
  assert.equal(shouldDismissDrag(30, 0.8, 900), true);
  assert.equal(shouldDismissDrag(30, 0.5, 900), false);
});

test('an upward cancel flick springs back even past the distance threshold', () => {
  assert.equal(shouldDismissDrag(150, -0.6, 900), false);
});

test('interior downward pulls claim the drawer drag; horizontal swipes do not', () => {
  assert.equal(shouldClaimDrawerDrag(0, 12, 200, 400), true);
  assert.equal(shouldClaimDrawerDrag(4, 12, 200, 400), true);
  assert.equal(shouldClaimDrawerDrag(20, 12, 200, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, 6, 200, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, -12, 200, 400), false);
});

test('touches starting in Android edge back gesture zones never claim drawer drag', () => {
  assert.equal(shouldClaimDrawerDrag(0, 20, 0, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, 20, DRAWER_EDGE_INSET - 1, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, 20, 400 - DRAWER_EDGE_INSET + 1, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, 20, 400, 400), false);
  assert.equal(shouldClaimDrawerDrag(0, 20, DRAWER_EDGE_INSET, 400), true);
  assert.equal(shouldClaimDrawerDrag(0, 20, 400 - DRAWER_EDGE_INSET, 400), true);
});
