import { describe, expect, it } from 'vitest';
import {
  computeDailyNutritionSummary,
  computeMomentumAndScores,
  computeWeightSeries,
  createCalorieLogSchema,
  createFoodItemSchema,
  createGoalSchema,
  createSavedMealSchema,
  createWeightLogSchema,
  logWaterSchema,
  loginSchema,
  nutritionTargetSchema,
  registerSchema,
  STARTER_FOODS,
  STATUS_MOMENTUM_MULTIPLIER,
  STATUS_SCORE_FACTOR,
  updateGoalSchema,
  upsertCheckInSchema,
} from '@progress-graph/core';
import type {
  CalorieLog,
  CheckIn,
  ComputeMomentumOptions,
  Goal,
  NutritionTarget,
} from '@progress-graph/core';

function goal(id: string, overrides: Partial<Goal> = {}): Goal {
  return {
    id,
    title: id,
    category: 'Health',
    cadence: 'daily',
    weight: 2,
    createdAt: '2026-12-01',
    ...overrides,
  };
}

function score(goals: Goal[], checkIns: CheckIn[], options: Partial<ComputeMomentumOptions> = {}) {
  return computeMomentumAndScores({ goals, checkIns, endDateKey: '2026-12-02', range: 'all', ...options });
}

const target: NutritionTarget = { calories: 2_000, protein: 100, carbs: 200, fat: 80, waterMl: 2_000 };
const breakfast: CalorieLog = {
  dateKey: '2026-12-02',
  mealType: 'breakfast',
  name: 'Breakfast',
  calories: 450,
  protein: 25,
  carbs: 50,
  fat: 15,
};

describe('weighted momentum', () => {
  it('gives done, semi-done and not-done separate score and momentum factors', () => {
    expect(STATUS_SCORE_FACTOR).toEqual({ done: 1, semi_done: 0.5, not_done: 0 });
    expect(STATUS_MOMENTUM_MULTIPLIER).toEqual({ done: 1, semi_done: 0, not_done: -1 });
    const periodKey = '2026-12-02';
    const { points, summary } = score([
      goal('priority', { weight: 10, createdAt: periodKey }),
      goal('partial', { weight: 4, createdAt: periodKey }),
      goal('missed', { createdAt: periodKey }),
      goal('pending', { weight: 9, createdAt: periodKey }),
    ], [
      { goalId: 'priority', periodKey, status: 'done' },
      { goalId: 'partial', periodKey, status: 'semi_done' },
      { goalId: 'missed', periodKey, status: 'not_done' },
    ]);

    expect(points).toEqual([{
      periodKey, label: 'Dec 2', index: 108, delta: 8, completionRate: 75,
      doneCount: 1, semiDoneCount: 1, notDoneCount: 1, pendingCount: 1,
      totalWeight: 16, earnedWeight: 12,
    }]);
    expect(summary).toMatchObject({
      currentIndex: 108, startIndex: 100, netDelta: 8, percentChange: 8,
      status: 'climbing', avgCompletionRate: 75, streakDays: 1,
      totalDone: 1, totalSemiDone: 1, totalNotDone: 1,
      cadenceBreakdown: { daily: { completionRate: 75, pendingCount: 1 } },
    });
  });

  it.each([
    { statuses: ['done', 'done', 'done'], indices: [102, 104, 106], trend: 'climbing', streak: 3 },
    { statuses: ['semi_done', 'semi_done', 'semi_done'], indices: [100, 100, 100], trend: 'steady', streak: 0 },
    { statuses: ['not_done', 'not_done', 'not_done'], indices: [98, 96, 94], trend: 'declining', streak: 0 },
    { statuses: ['done', 'not_done', 'done'], indices: [102, 100, 102], trend: 'climbing', streak: 1 },
    { statuses: ['done', 'not_done', 'semi_done'], indices: [102, 100, 100], trend: 'steady', streak: 0 },
  ] as const)('summarizes $statuses as $trend', ({ statuses, indices, trend, streak }) => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
    const { points, summary } = score([goal('daily')], days.map((periodKey, index) => ({
      goalId: 'daily', periodKey, status: statuses[index],
    })), { endDateKey: '2026-12-03' });
    expect(points.map(({ index }) => index)).toEqual(indices);
    expect(summary.status).toBe(trend);
    expect(summary.streakDays).toBe(streak);
  });

  it('penalizes a closed miss and protects an open point from an absent check-in', () => {
    const { points, summary } = score([goal('daily', { createdAt: '2026-11-30' })], []);
    expect(points).toMatchObject([
      { periodKey: '2026-11-30', index: 100, notDoneCount: 0, completionRate: null },
      { periodKey: '2026-12-01', index: 98, notDoneCount: 1, completionRate: 0 },
      { periodKey: '2026-12-02', index: 98, pendingCount: 1, totalWeight: 0, completionRate: null },
    ]);
    expect(summary.avgCompletionRate).toBe(0);
    expect(summary.status).toBe('declining');
    expect(score([goal('daily')], [], { todayDateKey: '2026-12-03' }).points.at(-1))
      .toMatchObject({ notDoneCount: 1, pendingCount: 0, delta: -2, completionRate: 0 });
  });

  it('counts a creation-day miss once tracking has started and includes the archive day', () => {
    const { points } = score([
      goal('tracked'),
      goal('archived', { weight: 10, archivedAt: '2026-12-01T22:00:00+05:45' }),
      goal('future', { createdAt: '2026-12-03' }),
    ], [{ goalId: 'tracked', periodKey: '2026-12-01', status: 'done' }]);
    expect(points).toMatchObject([
      { delta: -8, doneCount: 1, notDoneCount: 1, pendingCount: 0 },
      { delta: 0, doneCount: 0, notDoneCount: 0, pendingCount: 1 },
    ]);
  });

  it('keeps an active streak through an unscored today and averages scored points', () => {
    const { summary } = score([goal('daily')], [
      { goalId: 'daily', periodKey: '2026-12-01', status: 'semi_done' },
      { goalId: 'daily', periodKey: '2026-12-02', status: 'done' },
    ], { endDateKey: '2026-12-03' });
    expect(summary.streakDays).toBe(1);
    expect(summary.avgCompletionRate).toBe(75);
  });

  it.each([['7d', 7], ['30d', 30], ['90d', 90]] as const)(
    'includes the end date in the %s range with no goals',
    (range, length) => {
      const { points, summary } = score([], [], { range });
      expect(points).toHaveLength(length);
      expect(points.at(-1)).toMatchObject({ periodKey: '2026-12-02', index: 100, completionRate: null });
      expect(summary).toMatchObject({ currentIndex: 100, netDelta: 0, status: 'steady' });
    },
  );
});

describe('weekly and monthly momentum', () => {
  it('attributes mixed-cadence check-ins and misses once on their effective dates', () => {
    const createdAt = '2026-11-27';
    const goals = [
      goal('daily', { createdAt: '2026-12-02' }),
      goal('weekly-logged', { cadence: 'weekly', createdAt, weight: 5 }),
      goal('weekly-missed', { cadence: 'weekly', createdAt }),
      goal('monthly-logged', { cadence: 'monthly', createdAt, weight: 4 }),
      goal('monthly-missed', { cadence: 'monthly', createdAt, weight: 3 }),
    ];
    const { points, summary } = score(goals, [
      { goalId: 'weekly-logged', periodKey: '2026-W48', status: 'done', createdAt: '2026-11-27T10:00:00+05:45' },
      { goalId: 'monthly-logged', periodKey: '2026-11', status: 'semi_done', createdAt: '2026-11-28T11:00:00Z' },
      { goalId: 'daily', periodKey: '2026-12-02', status: 'done' },
    ]);
    expect(points).toMatchObject([
      { periodKey: '2026-11-27', delta: 5, doneCount: 1 },
      { periodKey: '2026-11-28', delta: 0, semiDoneCount: 1, completionRate: 50 },
      { periodKey: '2026-11-29', delta: -2, notDoneCount: 1 },
      { periodKey: '2026-11-30', delta: -3, notDoneCount: 1 },
      { periodKey: '2026-12-01', delta: 0, pendingCount: 0, completionRate: null },
      { periodKey: '2026-12-02', delta: 2, doneCount: 1, pendingCount: 4, completionRate: 100 },
    ]);
    expect(summary.cadenceBreakdown).toMatchObject({
      daily: { delta: 2, doneCount: 1, pendingCount: 0 },
      weekly: { delta: 3, doneCount: 1, notDoneCount: 1, pendingCount: 2 },
      monthly: { delta: -3, semiDoneCount: 1, notDoneCount: 1, pendingCount: 2 },
    });
  });

  it('scores a late monthly backfill once at month end and keeps the new month pending', () => {
    const { points } = score([goal('monthly', { cadence: 'monthly', createdAt: '2025-12-04' })], [
      { goalId: 'monthly', periodKey: '2025-12', status: 'done', createdAt: '2026-01-02' },
    ], { range: '30d', endDateKey: '2026-01-04', cadenceFilter: 'monthly' });
    expect(points).toMatchObject([
      { periodKey: '2025-12', label: 'Dec 2025', delta: 2, doneCount: 1 },
      { periodKey: '2026-01', label: 'Jan 2026', delta: 0, pendingCount: 1 },
    ]);
  });

  it('includes an overlapping ISO week in the weekly filter and closes it at the boundary', () => {
    const { points } = score([
      goal('weekly', { cadence: 'weekly', createdAt: '2020-12-28' }),
      goal('daily', { createdAt: '2020-12-29' }),
    ], [], { range: '7d', endDateKey: '2021-01-04', cadenceFilter: 'weekly' });
    expect(points).toMatchObject([
      { periodKey: '2020-W53', delta: -2, notDoneCount: 1, totalWeight: 2 },
      { periodKey: '2021-W01', delta: 0, pendingCount: 1 },
    ]);
  });

  it('uses the visible date for undated check-ins and keeps results recorded before archive', () => {
    const { points } = score([
      goal('archived', { cadence: 'weekly', createdAt: '2026-11-30', archivedAt: '2026-12-01' }),
      goal('undated', { cadence: 'weekly', createdAt: '2026-11-30' }),
    ], [
      { goalId: 'archived', periodKey: '2026-W49', status: 'done', createdAt: '2026-12-01' },
      { goalId: 'undated', periodKey: '2026-W49', status: 'done' },
    ]);
    expect(points).toMatchObject([
      { periodKey: '2026-11-30', delta: 0 },
      { periodKey: '2026-12-01', delta: 2 },
      { periodKey: '2026-12-02', delta: 2 },
    ]);
  });

  it('places a weekly result before the daily window while retaining its overlapping weekly point', () => {
    const goals = [goal('weekly', { cadence: 'weekly', createdAt: '2026-11-23' })];
    const checkIns: CheckIn[] = [
      { goalId: 'weekly', periodKey: '2026-W48', status: 'done', createdAt: '2026-11-25' },
    ];
    expect(score(goals, checkIns, { range: '7d' }).summary.totalDone).toBe(0);
    expect(score(goals, checkIns, { range: '7d', cadenceFilter: 'weekly' }).points).toMatchObject([
      { periodKey: '2026-W48', doneCount: 1, delta: 2 },
      { periodKey: '2026-W49', pendingCount: 1, delta: 0 },
    ]);
  });
});

describe('nutrition and weight', () => {
  it('sums logged portions and reports nutrient and water target progress', () => {
    const lunch: CalorieLog = {
      ...breakfast, mealType: 'lunch', name: 'Lunch', calories: 650, protein: 50, carbs: 70, fat: 25,
    };
    expect(computeDailyNutritionSummary(target, [breakfast, lunch], [
      { dateKey: breakfast.dateKey, amountMl: 500 },
      { dateKey: breakfast.dateKey, amountMl: 750 },
    ])).toEqual({
      calories: 1_100, protein: 75, carbs: 120, fat: 40, waterMl: 1_250,
      remainingCalories: 900, surplusCalories: 0,
      proteinPercent: 75, carbsPercent: 60, fatPercent: 50, waterPercent: 62.5,
    });
  });

  it('reports surplus, handles zero macro targets, and returns zero totals for empty logs', () => {
    expect(computeDailyNutritionSummary({ ...target, calories: 400, protein: 0 }, [breakfast], []))
      .toMatchObject({ remainingCalories: 0, surplusCalories: 50, proteinPercent: 0 });
    expect(computeDailyNutritionSummary(target, [], []))
      .toMatchObject({ calories: 0, remainingCalories: 2_000, waterPercent: 0 });
  });

  it('sorts and computes a seven-calendar-day average using logs outside the display range', () => {
    const logs = [
      { dateKey: '2026-12-10', weightKg: 78 },
      { dateKey: '2026-12-02', weightKg: 88 },
      { dateKey: '2026-12-07', weightKg: 82 },
      { dateKey: '2026-12-04', weightKg: 86 },
    ];
    expect(computeWeightSeries(logs, 4)).toEqual([
      { dateKey: '2026-12-07', weightKg: 82, movingAvg7d: 256 / 3 },
      { dateKey: '2026-12-10', weightKg: 78, movingAvg7d: 82 },
    ]);
  });

  it('uses the latest same-day reading and handles empty or zero-day ranges', () => {
    const logs = [
      { dateKey: '2026-12-02', weightKg: 80, createdAt: '2026-12-02T13:00:00Z' },
      { dateKey: '2026-12-02', weightKg: 83, createdAt: '2026-12-02T08:00:00Z' },
    ];
    expect(computeWeightSeries(logs, 1)).toEqual([
      { dateKey: '2026-12-02', weightKg: 80, movingAvg7d: 80 },
    ]);
    expect(computeWeightSeries(logs, 0)).toEqual([]);
    expect(computeWeightSeries([], 7)).toEqual([]);
  });

  it('exports starter foods with unique ids and valid measured servings', () => {
    expect(STARTER_FOODS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(STARTER_FOODS.map(({ id }) => id)).size).toBe(STARTER_FOODS.length);
    for (const { id, ...food } of STARTER_FOODS) {
      expect(createFoodItemSchema.safeParse(food).success, id).toBe(true);
    }
    expect(STARTER_FOODS.find(({ id }) => id === 'white-rice')).toMatchObject({
      servingLabel: '1 cup (158 g)', calories: 205, carbs: 44.5,
    });
  });
});

describe('API schemas', () => {
  it('validates auth fields and rejects unexpected properties', () => {
    const credentials = { email: 'user@example.com', password: 'some-password' };
    expect(registerSchema.safeParse({ ...credentials, name: 'User' }).success).toBe(true);
    expect(registerSchema.safeParse({ ...credentials, password: 'short' }).success).toBe(false);
    expect(loginSchema.safeParse(credentials).success).toBe(true);
    expect(loginSchema.safeParse({ ...credentials, admin: true }).success).toBe(false);
  });

  it('accepts valid goal weights, requires intentional updates, and reserves pending for scoring', () => {
    const input = { title: 'Walk', cadence: 'daily', category: 'Health' };
    for (const weight of [1, 10]) {
      expect(createGoalSchema.safeParse({ ...input, weight }).success).toBe(true);
    }
    for (const weight of [0, 11, '5', 1.5]) {
      expect(createGoalSchema.safeParse({ ...input, weight }).success).toBe(false);
    }
    expect(updateGoalSchema.safeParse({ archivedAt: null }).success).toBe(true);
    expect(updateGoalSchema.safeParse({}).success).toBe(false);
    expect(updateGoalSchema.safeParse({ id: 'unexpected', weight: 5 }).success).toBe(false);
    expect(upsertCheckInSchema.safeParse({
      goalId: 'walk', periodKey: '2026-12-02', status: 'pending',
    }).success).toBe(false);
  });

  it('validates measured nutrition amounts and nested saved meal items', () => {
    expect(nutritionTargetSchema.safeParse(target).success).toBe(true);
    expect(nutritionTargetSchema.safeParse({ ...target, waterMl: 0 }).success).toBe(false);
    expect(createCalorieLogSchema.safeParse(breakfast).success).toBe(true);
    expect(createCalorieLogSchema.safeParse({ ...breakfast, fat: -1 }).success).toBe(false);
    const food = { name: 'Tea', category: 'Beverages', servingLabel: '1 cup', calories: 0, protein: 0, carbs: 0, fat: 0 };
    expect(createFoodItemSchema.safeParse(food).success).toBe(true);
    const items = [{ foodItemId: 'egg', quantity: 1.5 }];
    expect(createSavedMealSchema.safeParse({ name: 'Breakfast', items }).success).toBe(true);
    expect(createSavedMealSchema.safeParse({ name: 'Breakfast', items: [] }).success).toBe(false);
    expect(createSavedMealSchema.safeParse({
      name: 'Breakfast', items: [{ ...items[0], amount: 1 }],
    }).success).toBe(false);
    expect(logWaterSchema.safeParse({ dateKey: breakfast.dateKey, amountMl: 250 }).success).toBe(true);
    expect(logWaterSchema.safeParse({ dateKey: breakfast.dateKey, amountMl: 0 }).success).toBe(false);
    expect(createWeightLogSchema.safeParse({ dateKey: breakfast.dateKey, weightKg: 75.5 }).success).toBe(true);
    expect(createWeightLogSchema.safeParse({ dateKey: breakfast.dateKey, weightKg: 0 }).success).toBe(false);
  });
});
