import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { MAINTAIN_TOLERANCE_KG, goalProgress, parseWeightGoal, weeklyRate } from '../weightGoal.ts';

const close = (actual: number | null, expected: number) => {
  assert.notEqual(actual, null);
  assert.ok(Math.abs(actual! - expected) < 1e-9, `${actual} ≈ ${expected}`);
};

describe('losing weight', () => {
  const goal = { startWeightKg: 90, targetWeightKg: 80 };

  test('measures progress from start toward a lower target', () => {
    const progress = goalProgress(goal, 86);
    assert.equal(progress.direction, 'lose');
    close(progress.progressPercent, 40);
    close(progress.remainingKg, 6);
    assert.equal(progress.reached, false);
  });

  test('is reached at or below the target', () => {
    for (const current of [80, 78.5]) {
      const progress = goalProgress(goal, current);
      assert.equal(progress.reached, true);
      assert.equal(progress.progressPercent, 100);
      assert.equal(progress.remainingKg, 0);
    }
  });

  test('gaining past the start shows no progress rather than negative', () => {
    const progress = goalProgress(goal, 92);
    assert.equal(progress.progressPercent, 0);
    close(progress.remainingKg, 12);
  });
});

describe('gaining weight', () => {
  const goal = { startWeightKg: 60, targetWeightKg: 70 };

  test('measures progress from start toward a higher target', () => {
    const progress = goalProgress(goal, 62.5);
    assert.equal(progress.direction, 'gain');
    close(progress.progressPercent, 25);
    close(progress.remainingKg, 7.5);
    assert.equal(progress.reached, false);
  });

  test('is reached at or above the target', () => {
    const progress = goalProgress(goal, 71);
    assert.equal(progress.reached, true);
    assert.equal(progress.remainingKg, 0);
  });
});

describe('maintaining weight', () => {
  test('holds while within the tolerance of the target', () => {
    const goal = { startWeightKg: 75, targetWeightKg: 75 };
    assert.equal(goalProgress(goal, 75 + MAINTAIN_TOLERANCE_KG).reached, true);
    const drifted = goalProgress(goal, 77.5);
    assert.equal(drifted.direction, 'maintain');
    assert.equal(drifted.reached, false);
    close(drifted.remainingKg, 2.5);
    assert.equal(drifted.weeksToGoal, null);
  });
});

describe('weekly pace', () => {
  test('needs two weigh-ins at least three days apart', () => {
    assert.equal(weeklyRate([]), null);
    assert.equal(weeklyRate([{ dateKey: '2026-12-01', weightKg: 80 }]), null);
    assert.equal(
      weeklyRate([
        { dateKey: '2026-12-01', weightKg: 80 },
        { dateKey: '2026-12-03', weightKg: 79 },
      ]),
      null,
    );
  });

  test('fits a line through the weigh-ins in kg per week', () => {
    close(
      weeklyRate([
        { dateKey: '2026-11-19', weightKg: 82 },
        { dateKey: '2026-11-26', weightKg: 81.5 },
        { dateKey: '2026-12-03', weightKg: 81 },
      ]),
      -0.5,
    );
  });

  test('spans month boundaries by calendar days', () => {
    close(
      weeklyRate([
        { dateKey: '2026-02-26', weightKg: 70 },
        { dateKey: '2026-03-05', weightKg: 71 },
      ]),
      1,
    );
  });

  test('estimates whole weeks to the target when heading toward it', () => {
    const logs = [
      { dateKey: '2026-11-19', weightKg: 87 },
      { dateKey: '2026-12-03', weightKg: 86 },
    ];
    const progress = goalProgress({ startWeightKg: 90, targetWeightKg: 80 }, 86, logs);
    close(progress.weeklyRateKg, -0.5);
    assert.equal(progress.weeksToGoal, 12);
  });

  test('gives no estimate while trending away from the target', () => {
    const logs = [
      { dateKey: '2026-11-19', weightKg: 85 },
      { dateKey: '2026-12-03', weightKg: 86 },
    ];
    const progress = goalProgress({ startWeightKg: 90, targetWeightKg: 80 }, 86, logs);
    close(progress.weeklyRateKg, 0.5);
    assert.equal(progress.weeksToGoal, null);
  });

  test('estimates time for a gaining goal too', () => {
    const logs = [
      { dateKey: '2026-11-05', weightKg: 60 },
      { dateKey: '2026-12-03', weightKg: 61 },
    ];
    assert.equal(goalProgress({ startWeightKg: 60, targetWeightKg: 65 }, 61, logs).weeksToGoal, 16);
  });
});

describe('stored goal', () => {
  test('round-trips through JSON, with or without an optional pace', () => {
    const goal = { startWeightKg: 90, targetWeightKg: 80 };
    assert.deepEqual(parseWeightGoal(JSON.parse(JSON.stringify(goal))), goal);

    const withPace = { startWeightKg: 90, targetWeightKg: 80, weeklyPaceKg: 0.5 };
    assert.deepEqual(parseWeightGoal(JSON.parse(JSON.stringify(withPace))), withPace);

    // Out-of-range pace is dropped while keeping the valid weights.
    assert.deepEqual(parseWeightGoal({ startWeightKg: 90, targetWeightKg: 80, weeklyPaceKg: 5 }), goal);
  });

  test('rejects missing, non-numeric and implausible weights', () => {
    for (const raw of [
      null,
      'goal',
      { startWeightKg: 90 },
      { startWeightKg: '90', targetWeightKg: 80 },
      { startWeightKg: 90, targetWeightKg: 5 },
      { startWeightKg: 900, targetWeightKg: 80 },
      { startWeightKg: Number.NaN, targetWeightKg: 80 },
    ]) {
      assert.equal(parseWeightGoal(raw), null, JSON.stringify(raw));
    }
  });
});
