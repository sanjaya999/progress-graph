import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { computeWeightSeries } = await import('@progress-graph/core');
const { startsFrom, steppedText, typedKg, weightText, withWeighIn } = await import('../weighIns.ts');

test('steps of a tenth in the unit shown, without dust', () => {
  let text = '72.5';
  for (let press = 0; press < 7; press++) text = steppedText(text, 1, 'kg');
  assert.equal(text, '73.2');
  for (let press = 0; press < 12; press++) text = steppedText(text, -1, 'kg');
  assert.equal(text, '72.0');
  text = weightText(72.5, 'lb');
  assert.equal(text, '159.8');
  assert.equal(steppedText(text, 1, 'lb'), '159.9');
});

test('a first weigh-in starts at a round weight, and the steps stop at the ends', () => {
  assert.equal(steppedText('', 1, 'kg'), '70.0');
  assert.equal(steppedText('abc', -1, 'lb'), '155.0');
  assert.equal(steppedText('0.1', -1, 'kg'), '0.1');
  assert.equal(steppedText('700', 1, 'kg'), '700.0');
});

test('typed weights, with a comma too', () => {
  assert.equal(typedKg('72.5', 'kg'), 72.5);
  assert.equal(typedKg(' 72,5 ', 'kg'), 72.5);
  assert.equal(typedKg('72.', 'kg'), 72);
  assert.ok(Math.abs(typedKg('160', 'lb')! - 72.5748) < 0.001);
  for (const wrong of ['', '.', '0', '-5', '72.5.1', '701', 'kg']) assert.equal(typedKg(wrong, 'kg'), null, wrong);
});

const logs = [['2026-12-20', 74], ['2026-12-24', 73.4], ['2026-12-25', 73.6], ['2026-12-30', 72.9], ['2026-12-31', 73]].map(([dateKey, weightKg]) => ({ dateKey: dateKey as string, weightKg: weightKg as number }));
const close = (actual: ReturnType<typeof withWeighIn>, expected: ReturnType<typeof withWeighIn>) => {
  assert.deepEqual(actual.map(({ dateKey, weightKg }) => [dateKey, weightKg]), expected.map(({ dateKey, weightKg }) => [dateKey, weightKg]));
  actual.forEach((point, index) => assert.ok(Math.abs(point.movingAvg7d - expected[index].movingAvg7d) < 1e-9, point.dateKey));
};

test('a weigh-in saved, changed or taken away here gives the series the server will give', () => {
  const series = computeWeightSeries(logs, 90);
  for (const [dateKey, weightKg] of [['2027-01-01', 72.4], ['2026-12-25', 80], ['2026-12-22', 73.9], ['2026-12-01', 75]] as const) {
    const after = [...logs.filter((log) => log.dateKey !== dateKey), { dateKey, weightKg }];
    close(withWeighIn(series, dateKey, weightKg), computeWeightSeries(after, 90));
  }
  for (const { dateKey } of logs) close(withWeighIn(series, dateKey, null), computeWeightSeries(logs.filter((log) => log.dateKey !== dateKey), 90));
  close(withWeighIn([], '2027-01-01', 72), computeWeightSeries([{ dateKey: '2027-01-01', weightKg: 72 }], 90));
  assert.deepEqual(withWeighIn(computeWeightSeries([logs[0]], 90), logs[0].dateKey, null), []);
});

test('a day starts from the weigh-in before it', () => {
  const series = computeWeightSeries(logs, 90);
  assert.equal(startsFrom(series, '2027-01-01'), 73);
  assert.equal(startsFrom(series, '2026-12-28'), 73.6);
  assert.equal(startsFrom(series, '2026-11-01'), 74);
  assert.equal(startsFrom([], '2027-01-01'), null);
});
