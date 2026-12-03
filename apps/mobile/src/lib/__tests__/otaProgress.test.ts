import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  OTA_ESTIMATE_CEILING,
  OTA_ESTIMATE_FLOOR,
  apkProgressStatus,
  clampPercent,
  estimateOtaProgress,
  otaPhaseOf,
  otaProgressFor,
} from '../otaProgress.ts';

describe('clampPercent', () => {
  test('rounds into a whole 0–100 percent', () => {
    for (const [input, expected] of [
      [-5, 0],
      [0, 0],
      [41.6, 42],
      [100, 100],
      [140, 100],
      [Number.NaN, 0],
      [Number.POSITIVE_INFINITY, 0],
    ] as const) {
      assert.equal(clampPercent(input), expected, String(input));
    }
  });
});

describe('OTA download estimate', () => {
  test('starts above zero the moment a download begins', () => {
    assert.equal(estimateOtaProgress(0), OTA_ESTIMATE_FLOOR);
    assert.equal(estimateOtaProgress(-500), OTA_ESTIMATE_FLOOR);
  });

  test('only ever moves forward and slows near the ceiling', () => {
    let previous = estimateOtaProgress(0);
    for (let ms = 250; ms <= 60_000; ms += 250) {
      const next = estimateOtaProgress(ms);
      assert.ok(next >= previous, `went backwards at ${ms}ms`);
      previous = next;
    }
    const earlyGain = estimateOtaProgress(2000) - estimateOtaProgress(0);
    const lateGain = estimateOtaProgress(12_000) - estimateOtaProgress(10_000);
    assert.ok(earlyGain > lateGain * 3, `early ${earlyGain} vs late ${lateGain}`);
  });

  test('never claims to be finished while still downloading', () => {
    assert.equal(estimateOtaProgress(10 * 60_000), OTA_ESTIMATE_CEILING);
    assert.ok(OTA_ESTIMATE_CEILING < 100);
  });
});

describe('OTA phase and progress', () => {
  test('a pending update wins over the in-flight flags', () => {
    assert.equal(otaPhaseOf({ isChecking: true, isDownloading: true, isUpdatePending: true }), 'ready');
    assert.equal(otaPhaseOf({ isChecking: true, isDownloading: true, isUpdatePending: false }), 'downloading');
    assert.equal(otaPhaseOf({ isChecking: true, isDownloading: false, isUpdatePending: false }), 'checking');
    assert.equal(otaPhaseOf({ isChecking: false, isDownloading: false, isUpdatePending: false }), 'idle');
  });

  test('reads 100% only once the update is ready', () => {
    assert.equal(otaProgressFor('ready', 0), 100);
    assert.equal(otaProgressFor('downloading', 0), OTA_ESTIMATE_FLOOR);
    assert.ok(otaProgressFor('downloading', 60_000) < 100);
    assert.equal(otaProgressFor('checking', 60_000), 0);
    assert.equal(otaProgressFor('idle', 60_000), 0);
  });
});

describe('APK progress status', () => {
  test('hands over to the installer only at 100%', () => {
    assert.equal(apkProgressStatus(0), 'Downloading update…');
    assert.equal(apkProgressStatus(99.4), 'Downloading update…');
    assert.equal(apkProgressStatus(100), 'Opening installer…');
  });
});
