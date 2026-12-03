import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { leadSign, leadText, linePath, pickIndex } from '../chartGeometry.ts';

const x = (index: number) => index * 10;
const y = (value: number) => 100 - value;

describe('linePath', () => {
  test('draws one connected run through every value', () => {
    assert.equal(linePath([10, 20, 30], x, y), 'M0 90 L10 80 L20 70');
  });

  test('lifts the pen at nulls instead of bridging the gap', () => {
    assert.equal(linePath([10, null, 30, 40], x, y), 'M0 90 M20 70 L30 60');
    assert.equal(linePath([null, null, 5, 6, null, 7], x, y), 'M20 95 L30 94 M50 93');
  });

  test('is empty when nothing is drawable', () => {
    assert.equal(linePath([], x, y), '');
    assert.equal(linePath([null, null], x, y), '');
    assert.equal(linePath([Number.NaN], x, y), '');
  });
});

describe('pickIndex', () => {
  test('maps a position to the slot under it', () => {
    assert.equal(pickIndex(0, 0, 100, 4), 0);
    assert.equal(pickIndex(24.9, 0, 100, 4), 0);
    assert.equal(pickIndex(25, 0, 100, 4), 1);
    assert.equal(pickIndex(99, 0, 100, 4), 3);
    assert.equal(pickIndex(60, 20, 100, 4), 1);
  });

  test('clamps drags past either edge', () => {
    assert.equal(pickIndex(-40, 0, 100, 4), 0);
    assert.equal(pickIndex(100, 0, 100, 4), 3);
    assert.equal(pickIndex(900, 0, 100, 4), 3);
  });

  test('has nothing to pick without points or width', () => {
    assert.equal(pickIndex(10, 0, 100, 0), -1);
    assert.equal(pickIndex(10, 0, 0, 5), -1);
  });
});

describe('leadSign', () => {
  test('reads ahead, behind and level around the 0.05 threshold', () => {
    assert.equal(leadSign(104.5, 100), 1);
    assert.equal(leadSign(95, 100), -1);
    assert.equal(leadSign(100.04, 100), 0);
    assert.equal(leadSign(99.96, 100), 0);
    assert.equal(leadSign(100.06, 100), 1);
  });

  test('is level when either side is missing', () => {
    assert.equal(leadSign(null, 100), 0);
    assert.equal(leadSign(100, null), 0);
    assert.equal(leadSign(null, null), 0);
  });
});

describe('leadText', () => {
  test('prints a signed lead with the true minus', () => {
    assert.deepEqual(leadText(4.46, 1), { sign: 1, text: '+4.5 ahead' });
    assert.deepEqual(leadText(-2.04, 1), { sign: -1, text: '−2.0 behind' });
    assert.deepEqual(leadText(7.2, 0, ' pts'), { sign: 1, text: '+7 pts ahead' });
  });

  test('calls a lead that rounds to zero level', () => {
    assert.deepEqual(leadText(0.04, 1), { sign: 0, text: 'Level' });
    assert.deepEqual(leadText(-0.3, 0, ' pts'), { sign: 0, text: 'Level' });
  });
});
