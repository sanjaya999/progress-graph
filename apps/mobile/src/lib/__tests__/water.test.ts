import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MAX_WATER_ML, QUICK_WATER_ML, WATER_PRESETS, parseWaterMl, waterLabel } from '../water.ts';

describe('custom water amount', () => {
  test('accepts any whole millilitre amount a person drinks', () => {
    for (const [text, amountMl] of [
      ['20', 20],
      ['150', 150],
      [' 330 ', 330],
      ['750ml', 750],
      ['1 ML', 1],
      [String(MAX_WATER_ML), MAX_WATER_ML],
    ] as const) {
      assert.equal(parseWaterMl(text), amountMl, text);
    }
  });

  test('rejects empty, zero, fractional, negative and implausibly large amounts', () => {
    for (const text of ['', '  ', '0', '-5', '2.5', '1e3', 'abc', String(MAX_WATER_ML + 1)]) {
      assert.equal(parseWaterMl(text), null, text);
    }
  });

  test('every offered amount is itself a valid custom amount', () => {
    for (const amountMl of [...QUICK_WATER_ML, ...WATER_PRESETS.map((preset) => preset.amountMl)]) {
      assert.equal(parseWaterMl(String(amountMl)), amountMl);
    }
  });
});

describe('water label', () => {
  test('shows millilitres below a litre and exact litres above', () => {
    assert.equal(waterLabel(20), '20 ml');
    assert.equal(waterLabel(250), '250 ml');
    assert.equal(waterLabel(1_000), '1 L');
    assert.equal(waterLabel(1_500), '1.5 L');
  });

  test('never rounds an amount into a litre figure it is not', () => {
    assert.equal(waterLabel(1_050), '1050 ml');
  });
});
