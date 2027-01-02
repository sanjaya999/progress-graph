import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MIN_TARGET_KCAL,
  estimateMaintenance,
  filterPlausibleIntake,
  maintenanceProgressPercent,
  maintenanceProgressText,
  suggestCalorieTarget,
  suggestionText,
} from '../maintenance.ts';
import type { DailyIntake } from '../maintenance.ts';
import type { WeighIn } from '../weightGoal.ts';

function dateKey(offsetDays: number, base = '2026-11-16'): string {
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function steadyIntake(days: number, calories: number, startOffset = 0): DailyIntake[] {
  return Array.from({ length: days }, (_, i) => ({ dateKey: dateKey(startOffset + i), calories }));
}

function linearWeights(offsets: readonly number[], startKg: number, weeklySlopeKg: number): WeighIn[] {
  return offsets.map((day) => ({
    dateKey: dateKey(day),
    weightKg: startKg + (weeklySlopeKg / 7) * day,
  }));
}

describe('insufficient data gating', () => {
  test('reports progress when empty or under any threshold', () => {
    const empty = estimateMaintenance({ intake: [], weights: [] });
    assert.equal(empty.status, 'insufficient');
    assert.equal(maintenanceProgressText(empty), '0 of 10 days logged');
    assert.equal(maintenanceProgressPercent(empty), 0);

    const shortFood = estimateMaintenance({
      intake: steadyIntake(6, 2200),
      weights: linearWeights([0, 5, 10, 15, 20], 75, -0.3),
    });
    assert.equal(shortFood.status, 'insufficient');
    assert.equal(shortFood.loggedDays, 6);
    assert.equal(maintenanceProgressText(shortFood), '6 of 10 days logged');
    assert.equal(maintenanceProgressPercent(shortFood), 60);

    const shortWeights = estimateMaintenance({
      intake: steadyIntake(12, 2200),
      weights: linearWeights([0, 7, 14], 75, -0.3),
    });
    assert.equal(shortWeights.status, 'insufficient');
    assert.equal(shortWeights.weighIns, 3);
    assert.equal(maintenanceProgressText(shortWeights), '3 of 4 weigh-ins');
    assert.equal(maintenanceProgressPercent(shortWeights), 75);

    const shortSpan = estimateMaintenance({
      intake: steadyIntake(12, 2200),
      weights: linearWeights([0, 3, 7, 10], 75, -0.3),
    });
    assert.equal(shortSpan.status, 'insufficient');
    assert.equal(shortSpan.spanDays, 10);
    assert.equal(maintenanceProgressText(shortSpan), '10 of 14 days tracked');
  });

  test('never counts missing, zero or partial days toward the 10-day minimum', () => {
    const intake: DailyIntake[] = [
      ...steadyIntake(8, 2200, 0),
      { dateKey: dateKey(8), calories: 0 },
      { dateKey: dateKey(9), calories: 350 },
      { dateKey: dateKey(10), calories: 750 },
      { dateKey: dateKey(11), calories: 950, entryCount: 1 },
    ];
    const est = estimateMaintenance({
      intake,
      weights: linearWeights([0, 5, 10, 15, 20], 75, 0),
    });
    assert.equal(est.status, 'insufficient');
    assert.equal(est.loggedDays, 8);
  });
});

describe('partial and missing intake filtering', () => {
  test('skips zeros, below-floor logs, low single-entry logs and low outliers relative to median', () => {
    const days: DailyIntake[] = [
      ...steadyIntake(10, 2600, 0),
      { dateKey: dateKey(10), calories: 0 },
      { dateKey: dateKey(11), calories: 420 }, // < 800 floor
      { dateKey: dateKey(12), calories: 1000, entryCount: 1 }, // single partial entry
      { dateKey: dateKey(13), calories: 1050 }, // < 45% of 2600 (1170)
      { dateKey: dateKey(14), calories: 1900, entryCount: 1 }, // single large meal >= 1200 -> kept
    ];
    const { kept, skipped } = filterPlausibleIntake(days);
    assert.equal(kept.length, 11);
    assert.equal(skipped, 3); // zero-kcal days are missing, not skipped partial logs
  });

  test('omits today in-progress intake via excludeIntakeDateKey while keeping today weigh-in', () => {
    const today = dateKey(20);
    const intake: DailyIntake[] = [
      ...steadyIntake(15, 2400, 0),
      { dateKey: today, calories: 900 }, // breakfast only so far
    ];
    const weights = linearWeights([0, 7, 14, 20], 75, 0);
    const est = estimateMaintenance({ intake, weights, asOfDateKey: today, excludeIntakeDateKey: today });
    assert.equal(est.status, 'ready');
    assert.equal(est.loggedDays, 15);
    assert.equal(est.avgIntakeKcal, 2400);
    assert.equal(est.weighIns, 4);
    assert.equal(est.maintenanceKcal, 2400);
  });
});

describe('TDEE estimation and trend smoothing', () => {
  test('estimates maintenance accurately when losing, maintaining or gaining', () => {
    // Eating 2,120 kcal while losing 0.3 kg/wk => TDEE = 2120 + (0.3/7)*7700 = 2450 kcal.
    const losing = estimateMaintenance({
      intake: steadyIntake(18, 2120, 0),
      weights: linearWeights([0, 4, 8, 12, 16, 20], 76, -0.3),
      goal: { startWeightKg: 80, targetWeightKg: 70, weeklyPaceKg: 0.36 },
    });
    assert.equal(losing.status, 'ready');
    assert.equal(losing.maintenanceKcal, 2450);
    assert.ok(Math.abs(losing.weeklyTrendKg - -0.3) < 1e-6);
    assert.equal(losing.suggestedTargetKcal, 2050);
    assert.equal(losing.dailyDeltaKcal, -400);

    // Eating 2,950 kcal while gaining 0.5 kg/wk => TDEE = 2950 - 550 = 2400 kcal.
    const gaining = estimateMaintenance({
      intake: steadyIntake(16, 2950, 0),
      weights: linearWeights([0, 5, 10, 15, 20], 68, 0.5),
    });
    assert.equal(gaining.status, 'ready');
    assert.equal(gaining.maintenanceKcal, 2400);
    assert.equal(gaining.suggestedTargetKcal, 2400);
  });

  test('smooths water-weight noise via least squares rather than raw endpoints', () => {
    // True weight is flat at 75.0 kg, but first and last weigh-ins have +0.8/-0.8 kg swings.
    const weights: WeighIn[] = [
      { dateKey: dateKey(0), weightKg: 75.8 },
      { dateKey: dateKey(3), weightKg: 74.6 },
      { dateKey: dateKey(6), weightKg: 75.1 },
      { dateKey: dateKey(9), weightKg: 74.9 },
      { dateKey: dateKey(12), weightKg: 75.2 },
      { dateKey: dateKey(15), weightKg: 74.9 },
      { dateKey: dateKey(18), weightKg: 75.1 },
      { dateKey: dateKey(21), weightKg: 74.2 },
    ];
    const est = estimateMaintenance({
      intake: steadyIntake(18, 2300, 0),
      weights,
    });
    assert.equal(est.status, 'ready');
    // Raw endpoint delta (-1.6 kg / 21d) would falsely add +587 kcal -> ~2900 kcal.
    // Smoothed OLS slope cuts the endpoint distortion roughly in half (~2575 -> 2600 kcal).
    assert.ok(est.maintenanceKcal <= 2600, `expected smoothed TDEE <= 2600, got ${est.maintenanceKcal}`);
    assert.ok(est.uncertaintyKcal >= 150, `expected wider uncertainty on noisy weigh-ins, got ${est.uncertaintyKcal}`);
  });

  test('ignores logs older than the 28-day window', () => {
    const intake: DailyIntake[] = [
      // Old high-calorie phase outside the 28-day window (offsets 0..10).
      ...steadyIntake(10, 4000, 0),
      // Recent 21-day window (offsets 30..44) at 2,200 kcal.
      ...steadyIntake(15, 2200, 30),
    ];
    const weights: WeighIn[] = [
      { dateKey: dateKey(0), weightKg: 85 },
      ...linearWeights([30, 35, 40, 45, 50], 75, 0),
    ];
    const est = estimateMaintenance({ intake, weights, asOfDateKey: dateKey(50) });
    assert.equal(est.status, 'ready');
    assert.equal(est.avgIntakeKcal, 2200);
    assert.equal(est.maintenanceKcal, 2200);
    assert.equal(est.loggedDays, 15);
    assert.equal(est.weighIns, 5);
  });

  test('reflects weight and intake noise in the ± range', () => {
    const smooth = estimateMaintenance({
      intake: steadyIntake(21, 2300, 0),
      weights: linearWeights([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20], 75, -0.2),
    });
    const noisy = estimateMaintenance({
      intake: Array.from({ length: 12 }, (_, i) => ({
        dateKey: dateKey(i),
        calories: i % 2 === 0 ? 1800 : 2800,
      })),
      weights: [
        { dateKey: dateKey(0), weightKg: 76.4 },
        { dateKey: dateKey(5), weightKg: 74.3 },
        { dateKey: dateKey(10), weightKg: 76.1 },
        { dateKey: dateKey(15), weightKg: 74.0 },
      ],
    });
    assert.equal(smooth.status, 'ready');
    assert.equal(noisy.status, 'ready');
    assert.ok(smooth.uncertaintyKcal >= 50);
    assert.ok(noisy.uncertaintyKcal > smooth.uncertaintyKcal);
    assert.ok(noisy.uncertaintyKcal <= 600);
  });
});

describe('suggested calorie target and safety clamps', () => {
  test('uses maintenance when no goal is set or goal is reached', () => {
    assert.equal(suggestCalorieTarget(2400, 75, null).suggestedTargetKcal, 2400);
    assert.equal(
      suggestCalorieTarget(2400, 70, { startWeightKg: 80, targetWeightKg: 70 }).suggestedTargetKcal,
      2400,
    );
    assert.equal(
      suggestCalorieTarget(2400, 75.5, { startWeightKg: 75, targetWeightKg: 75 }).suggestedTargetKcal,
      2400,
    );
  });

  test('clamps weight-loss deficit to at most 1% of body weight per week and 1,000 kcal/day', () => {
    // 55 kg user requesting 1.0 kg/wk -> capped at 0.55 kg/wk = 605 kcal/day deficit.
    const light = suggestCalorieTarget(2200, 55, { startWeightKg: 60, targetWeightKg: 50, weeklyPaceKg: 1.0 });
    assert.equal(light.clamped, 'max_deficit');
    assert.ok(Math.abs(light.targetWeeklyPaceKg - -0.55) < 1e-6);
    assert.equal(light.suggestedTargetKcal, 1600);

    // 130 kg user requesting 1.5 kg/wk -> 1% would be 1.3 kg/wk (1,430 kcal), capped at 1,000 kcal/day.
    const heavy = suggestCalorieTarget(3500, 130, { startWeightKg: 135, targetWeightKg: 100, weeklyPaceKg: 1.5 });
    assert.equal(heavy.clamped, 'max_deficit');
    assert.equal(heavy.suggestedTargetKcal, 2500);
  });

  test('never suggests a target below the sensible kcal floor', () => {
    const low = suggestCalorieTarget(1500, 60, { startWeightKg: 65, targetWeightKg: 55, weeklyPaceKg: 0.5 });
    assert.equal(low.suggestedTargetKcal, MIN_TARGET_KCAL);
    assert.equal(low.clamped, 'floor');
  });

  test('adds a capped surplus for weight-gain goals', () => {
    const lean = suggestCalorieTarget(2400, 70, { startWeightKg: 68, targetWeightKg: 75 });
    assert.equal(lean.direction, 'gain');
    assert.equal(lean.clamped, null);
    assert.equal(lean.suggestedTargetKcal, 2700); // +275 kcal -> rounds to 2700

    const aggressive = suggestCalorieTarget(2400, 70, { startWeightKg: 68, targetWeightKg: 75, weeklyPaceKg: 1.0 });
    assert.equal(aggressive.clamped, 'max_surplus');
    assert.equal(aggressive.suggestedTargetKcal, 2800); // 0.5% of 70 kg = 0.35 kg/wk = +385 kcal -> 2800
  });
});

test('what a suggested goal does is said in the unit of the person', () => {
  const says = (suggestedTargetKcal: number, targetWeeklyPaceKg: number, unit: 'kg' | 'lb' = 'kg', clamped: 'floor' | 'max_deficit' | null = null) =>
    suggestionText({ suggestedTargetKcal, targetWeeklyPaceKg, clamped }, unit);
  assert.equal(says(1800, -0.5), '1,800 loses 0.5 kg a week');
  assert.equal(says(1800, -0.5, 'lb'), '1,800 loses 1.1 lb a week');
  assert.equal(says(2600, 0.25), '2,600 gains 0.25 kg a week');
  assert.equal(says(2350, 0), '2,350 keeps your weight');
  assert.equal(says(1200, -0.5, 'kg', 'floor'), '1,200 is the least to eat');
});
