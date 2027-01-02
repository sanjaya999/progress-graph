/**
 * Adaptive maintenance calories (TDEE) estimated from logged food intake and
 * smoothed body-weight trend, plus a safe daily calorie target for the user's
 * weight goal. Pure TypeScript with no device or React dependencies.
 */
import type { WeightUnit } from '@progress-graph/core';

import { formatNumber } from './numbers.ts';
import { MAINTAIN_TOLERANCE_KG } from './weightGoal.ts';
import type { GoalDirection, WeighIn, WeightGoal } from './weightGoal.ts';

const LB_PER_KG = 2.2046226218;
/** Approximate energy density of body-weight change, in kcal per kg. */
export const KCAL_PER_KG = 7700;
/** Rolling lookback window in days. */
export const WINDOW_DAYS = 28;
/** Minimum calendar days between the earliest and latest weigh-in in the window. */
export const MIN_SPAN_DAYS = 14;
/** Minimum plausible full-day food logs required in the window. */
export const MIN_LOGGED_DAYS = 10;
/** Minimum distinct weigh-in days required in the window. */
export const MIN_WEIGH_INS = 4;

/** Days below this are treated as incomplete food logs and skipped. */
export const MIN_PLAUSIBLE_KCAL = 800;
/** Upper sanity ceiling against obvious typos. */
export const MAX_PLAUSIBLE_KCAL = 15_000;
/** Days below this fraction of the user's median logged day are skipped as partial. */
export const PARTIAL_MEDIAN_RATIO = 0.45;
/** Single-entry days below this (when entry count is known) are skipped as partial. */
export const SINGLE_ENTRY_FLOOR_KCAL = 1200;

/** Minimum suggested daily calorie target. */
export const MIN_TARGET_KCAL = 1200;
/** Maximum safe weekly weight-loss rate as a share of current trend weight (1%/wk). */
export const MAX_LOSS_WEEKLY_FRACTION = 0.01;
/** Absolute daily calorie deficit cap. */
export const MAX_DEFICIT_KCAL = 1000;
/** Maximum weekly weight-gain rate as a share of current trend weight (0.5%/wk). */
export const MAX_GAIN_WEEKLY_FRACTION = 0.005;
/** Absolute daily calorie surplus cap. */
export const MAX_SURPLUS_KCAL = 500;
/** Default target pace when the user has not chosen one explicitly. */
export const DEFAULT_LOSE_PACE_KG = 0.5;
export const DEFAULT_GAIN_PACE_KG = 0.25;

/** Biological residual scale-noise floor (kg), so collinear weigh-ins never show ±0. */
const MIN_RESIDUAL_KG = 0.25;
const MIN_UNCERTAINTY_KCAL = 50;
const MAX_UNCERTAINTY_KCAL = 600;
const MIN_MAINTENANCE_KCAL = 800;
const MAX_MAINTENANCE_KCAL = 8000;
const ROUND_STEP_KCAL = 50;

const DAY_MS = 86_400_000;

export interface DailyIntake {
  dateKey: string;
  calories: number;
  /** Optional number of food entries logged that day. */
  entryCount?: number;
}

export interface MaintenanceInput {
  /** Daily food intake totals (missing or 0-kcal days are ignored). */
  intake: readonly DailyIntake[];
  /** Body-weight readings in kg. */
  weights: readonly WeighIn[];
  /** Optional weight goal used to derive the suggested daily calorie target. */
  goal?: WeightGoal | null;
  /** End date of the rolling 28-day window (`YYYY-MM-DD`); defaults to latest date present. */
  asOfDateKey?: string;
  /** Date to omit from intake (typically today, while logging is still in progress). */
  excludeIntakeDateKey?: string;
}

export interface InsufficientMaintenance {
  status: 'insufficient';
  loggedDays: number;
  requiredLoggedDays: number;
  weighIns: number;
  requiredWeighIns: number;
  spanDays: number;
  requiredSpanDays: number;
}

export type TargetClamp = 'floor' | 'max_deficit' | 'max_surplus' | null;

export interface ReadyMaintenance {
  status: 'ready';
  /** Estimated maintenance calories (TDEE), rounded to 50 kcal. */
  maintenanceKcal: number;
  /** ± uncertainty in kcal, rounded to 50 kcal, reflecting intake and scale noise. */
  uncertaintyKcal: number;
  /** Mean daily intake over plausible logged days, rounded to nearest kcal. */
  avgIntakeKcal: number;
  /** Fitted linear weight trend, in signed kg per week. */
  weeklyTrendKg: number;
  /** Smoothed weight at the start and end of the weigh-in span, in kg. */
  trendStartKg: number;
  trendEndKg: number;
  /** Suggested daily calorie target after goal pace and safety clamps, rounded to 50 kcal. */
  suggestedTargetKcal: number;
  /** Suggested target minus maintenance (negative for deficit, positive for surplus). */
  dailyDeltaKcal: number;
  /** Goal direction used for the suggestion (`maintain` when no goal or already reached). */
  direction: GoalDirection;
  /** Signed weekly pace (kg/wk) used for the suggestion after safety clamps. */
  targetWeeklyPaceKg: number;
  /** Which safety clamp engaged, if any. */
  clamped: TargetClamp;
  loggedDays: number;
  skippedDays: number;
  weighIns: number;
  spanDays: number;
}

export type MaintenanceEstimate = InsufficientMaintenance | ReadyMaintenance;

function dayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Drops empty and clearly partial food logs so incomplete days never pull down
 * the intake average. Missing days are never counted as 0.
 */
export function filterPlausibleIntake(days: readonly DailyIntake[]): {
  kept: DailyIntake[];
  skipped: number;
} {
  const positive = days.filter((d) => Number.isFinite(d.calories) && d.calories > 0);
  const pass1 = positive.filter((d) => {
    if (d.calories < MIN_PLAUSIBLE_KCAL || d.calories > MAX_PLAUSIBLE_KCAL) return false;
    if (d.entryCount !== undefined && d.entryCount <= 1 && d.calories < SINGLE_ENTRY_FLOOR_KCAL) return false;
    return true;
  });

  if (pass1.length < 3) {
    return { kept: pass1, skipped: positive.length - pass1.length };
  }

  const floor = Math.max(MIN_PLAUSIBLE_KCAL, median(pass1.map((d) => d.calories)) * PARTIAL_MEDIAN_RATIO);
  const kept = pass1.filter((d) => d.calories >= floor);
  return { kept, skipped: positive.length - kept.length };
}

/**
 * Computes adaptive maintenance calories (TDEE) and a goal-adjusted daily
 * target from food logs and weigh-ins inside a rolling 14–28 day window.
 */
export function estimateMaintenance(input: MaintenanceInput): MaintenanceEstimate {
  const weightByDate = new Map<string, WeighIn>();
  for (const row of input.weights) {
    if (Number.isFinite(row.weightKg) && row.weightKg > 0) {
      weightByDate.set(row.dateKey, row);
    }
  }
  const allWeights = [...weightByDate.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const intakeByDate = new Map<string, DailyIntake>();
  for (const row of input.intake) {
    if (!Number.isFinite(row.calories) || row.calories < 0) continue;
    const prev = intakeByDate.get(row.dateKey);
    if (prev) {
      intakeByDate.set(row.dateKey, {
        dateKey: row.dateKey,
        calories: prev.calories + row.calories,
        entryCount:
          prev.entryCount !== undefined && row.entryCount !== undefined ? prev.entryCount + row.entryCount : undefined,
      });
    } else {
      intakeByDate.set(row.dateKey, { ...row });
    }
  }
  const allIntake = [...intakeByDate.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const latestKey =
    input.asOfDateKey ??
    [allWeights.at(-1)?.dateKey, allIntake.at(-1)?.dateKey].filter((k): k is string => Boolean(k)).sort().at(-1);

  if (!latestKey) {
    return {
      status: 'insufficient',
      loggedDays: 0,
      requiredLoggedDays: MIN_LOGGED_DAYS,
      weighIns: 0,
      requiredWeighIns: MIN_WEIGH_INS,
      spanDays: 0,
      requiredSpanDays: MIN_SPAN_DAYS,
    };
  }

  const endDay = dayNumber(latestKey);
  const startDay = endDay - WINDOW_DAYS;

  const windowWeights = allWeights.filter((w) => {
    const d = dayNumber(w.dateKey);
    return d >= startDay && d <= endDay;
  });

  const windowIntake = allIntake.filter((row) => {
    if (row.dateKey === input.excludeIntakeDateKey) return false;
    const d = dayNumber(row.dateKey);
    return d >= startDay && d <= endDay;
  });

  const { kept: plausibleIntake, skipped: skippedDays } = filterPlausibleIntake(windowIntake);
  const loggedDays = plausibleIntake.length;
  const weighIns = windowWeights.length;
  const firstWeightDay = weighIns > 0 ? dayNumber(windowWeights[0].dateKey) : 0;
  const lastWeightDay = weighIns > 0 ? dayNumber(windowWeights[weighIns - 1].dateKey) : 0;
  const spanDays = weighIns >= 2 ? lastWeightDay - firstWeightDay : 0;

  if (loggedDays < MIN_LOGGED_DAYS || weighIns < MIN_WEIGH_INS || spanDays < MIN_SPAN_DAYS) {
    return {
      status: 'insufficient',
      loggedDays,
      requiredLoggedDays: MIN_LOGGED_DAYS,
      weighIns,
      requiredWeighIns: MIN_WEIGH_INS,
      spanDays,
      requiredSpanDays: MIN_SPAN_DAYS,
    };
  }

  // Ordinary least-squares trend line w(t) = intercept + slope * t, with t in [0, spanDays].
  const ts = windowWeights.map((w) => dayNumber(w.dateKey) - firstWeightDay);
  const meanT = ts.reduce((sum, t) => sum + t, 0) / weighIns;
  const meanW = windowWeights.reduce((sum, w) => sum + w.weightKg, 0) / weighIns;
  let stt = 0;
  let stw = 0;
  for (let i = 0; i < weighIns; i++) {
    const dt = ts[i] - meanT;
    stt += dt * dt;
    stw += dt * (windowWeights[i].weightKg - meanW);
  }
  const slopePerDay = stw / stt;
  const intercept = meanW - slopePerDay * meanT;
  const trendStartKg = intercept;
  const trendEndKg = intercept + slopePerDay * spanDays;
  const trendChangeKg = trendEndKg - trendStartKg;
  const weeklyTrendKg = slopePerDay * 7;

  let sse = 0;
  for (let i = 0; i < weighIns; i++) {
    const residual = windowWeights[i].weightKg - (intercept + slopePerDay * ts[i]);
    sse += residual * residual;
  }
  const residualSdKg = Math.max(MIN_RESIDUAL_KG, Math.sqrt(sse / (weighIns - 2)));
  const slopeSePerDay = residualSdKg / Math.sqrt(stt);

  const avgIntake = plausibleIntake.reduce((sum, d) => sum + d.calories, 0) / loggedDays;
  const intakeVariance =
    plausibleIntake.reduce((sum, d) => sum + (d.calories - avgIntake) ** 2, 0) / Math.max(1, loggedDays - 1);
  const intakeSe = Math.sqrt(intakeVariance / loggedDays);

  // TDEE = average intake − (trend change in kg × 7700) / days
  const rawTdee = avgIntake - (trendChangeKg * KCAL_PER_KG) / spanDays;
  const rawUncertainty = Math.hypot(intakeSe, slopeSePerDay * KCAL_PER_KG);

  const maintenanceKcal = roundToStep(clamp(rawTdee, MIN_MAINTENANCE_KCAL, MAX_MAINTENANCE_KCAL), ROUND_STEP_KCAL);
  const uncertaintyKcal = roundToStep(clamp(rawUncertainty, MIN_UNCERTAINTY_KCAL, MAX_UNCERTAINTY_KCAL), ROUND_STEP_KCAL);

  const suggestion = suggestCalorieTarget(maintenanceKcal, trendEndKg, input.goal ?? null);

  return {
    status: 'ready',
    maintenanceKcal,
    uncertaintyKcal,
    avgIntakeKcal: Math.round(avgIntake),
    weeklyTrendKg,
    trendStartKg,
    trendEndKg,
    suggestedTargetKcal: suggestion.suggestedTargetKcal,
    dailyDeltaKcal: suggestion.suggestedTargetKcal - maintenanceKcal,
    direction: suggestion.direction,
    targetWeeklyPaceKg: suggestion.targetWeeklyPaceKg,
    clamped: suggestion.clamped,
    loggedDays,
    skippedDays,
    weighIns,
    spanDays,
  };
}

/**
 * Turns estimated maintenance calories and a weight goal into a safe daily
 * calorie target, enforcing the ≤1%/wk loss limit, surplus cap, and kcal floor.
 */
export function suggestCalorieTarget(
  maintenanceKcal: number,
  currentWeightKg: number,
  goal: WeightGoal | null,
): {
  suggestedTargetKcal: number;
  direction: GoalDirection;
  targetWeeklyPaceKg: number;
  clamped: TargetClamp;
} {
  let direction: GoalDirection = 'maintain';
  let deltaKcal = 0;
  let targetWeeklyPaceKg = 0;
  let clamped: TargetClamp = null;

  if (goal) {
    const rawDirection: GoalDirection =
      goal.targetWeightKg < goal.startWeightKg ? 'lose' : goal.targetWeightKg > goal.startWeightKg ? 'gain' : 'maintain';
    const reached =
      rawDirection === 'lose'
        ? currentWeightKg <= goal.targetWeightKg
        : rawDirection === 'gain'
          ? currentWeightKg >= goal.targetWeightKg
          : Math.abs(currentWeightKg - goal.targetWeightKg) <= MAINTAIN_TOLERANCE_KG;

    if (!reached && rawDirection === 'lose') {
      direction = 'lose';
      const requested = goal.weeklyPaceKg ?? DEFAULT_LOSE_PACE_KG;
      const maxWeeklyLoss = Math.min(currentWeightKg * MAX_LOSS_WEEKLY_FRACTION, (MAX_DEFICIT_KCAL * 7) / KCAL_PER_KG);
      const safeLoss = Math.min(requested, maxWeeklyLoss);
      if (requested > maxWeeklyLoss + 1e-9) clamped = 'max_deficit';
      targetWeeklyPaceKg = -safeLoss;
      deltaKcal = -(safeLoss * KCAL_PER_KG) / 7;
    } else if (!reached && rawDirection === 'gain') {
      direction = 'gain';
      const requested = goal.weeklyPaceKg ?? DEFAULT_GAIN_PACE_KG;
      const maxWeeklyGain = Math.min(
        Math.max(DEFAULT_GAIN_PACE_KG, currentWeightKg * MAX_GAIN_WEEKLY_FRACTION),
        (MAX_SURPLUS_KCAL * 7) / KCAL_PER_KG,
      );
      const safeGain = Math.min(requested, maxWeeklyGain);
      if (requested > maxWeeklyGain + 1e-9) clamped = 'max_surplus';
      targetWeeklyPaceKg = safeGain;
      deltaKcal = (safeGain * KCAL_PER_KG) / 7;
    }
  }

  let suggestedTargetKcal = roundToStep(maintenanceKcal + deltaKcal, ROUND_STEP_KCAL);
  if (suggestedTargetKcal < MIN_TARGET_KCAL) {
    suggestedTargetKcal = MIN_TARGET_KCAL;
    clamped = 'floor';
  }

  return { suggestedTargetKcal, direction, targetWeeklyPaceKg, clamped };
}

/** What the suggested goal does, such as "1,800 loses 0.5 kg a week". */
export function suggestionText({ suggestedTargetKcal, targetWeeklyPaceKg, clamped }: Pick<ReadyMaintenance, 'suggestedTargetKcal' | 'targetWeeklyPaceKg' | 'clamped'>, unit: WeightUnit): string {
  const goal = formatNumber(suggestedTargetKcal);
  // Less than the chosen pace asks for, so that pace is not promised.
  if (clamped === 'floor') return `${goal} is the least to eat`;
  if (!targetWeeklyPaceKg) return `${goal} keeps your weight`;
  const perWeek = Math.abs(targetWeeklyPaceKg) * (unit === 'lb' ? LB_PER_KG : 1);
  // Two digits, as 0.25 kg a week is a pace of its own.
  return `${goal} ${targetWeeklyPaceKg < 0 ? 'loses' : 'gains'} ${Number(perWeek.toFixed(2))} ${unit} a week`;
}

/** Short progress label while collecting enough data, e.g. `6 of 10 days logged`. */
export function maintenanceProgressText(est: InsufficientMaintenance): string {
  if (est.loggedDays < est.requiredLoggedDays) {
    return `${est.loggedDays} of ${est.requiredLoggedDays} days logged`;
  }
  if (est.weighIns < est.requiredWeighIns) {
    return `${est.weighIns} of ${est.requiredWeighIns} weigh-ins`;
  }
  return `${est.spanDays} of ${est.requiredSpanDays} days tracked`;
}

/** 0–100 progress matching the active bottleneck shown by `maintenanceProgressText`. */
export function maintenanceProgressPercent(est: InsufficientMaintenance): number {
  if (est.loggedDays < est.requiredLoggedDays) {
    return (est.loggedDays / est.requiredLoggedDays) * 100;
  }
  if (est.weighIns < est.requiredWeighIns) {
    return (est.weighIns / est.requiredWeighIns) * 100;
  }
  return (est.spanDays / est.requiredSpanDays) * 100;
}
