/**
 * A body-weight target and how far along it the latest weigh-in is. Losing and
 * gaining are both supported. Stored on the device per account, in kilograms.
 */

export interface WeightGoal {
  startWeightKg: number;
  targetWeightKg: number;
  /** Optional desired weekly rate toward the target, in positive kg/week. */
  weeklyPaceKg?: number;
}

export interface WeighIn {
  dateKey: string;
  weightKg: number;
}

export type GoalDirection = 'lose' | 'gain' | 'maintain';

export interface GoalProgress {
  direction: GoalDirection;
  /** 0 to 100 along the way from start to target. */
  progressPercent: number;
  /** Kilograms still to lose or gain; 0 once reached. */
  remainingKg: number;
  reached: boolean;
  /** Signed trend in kg per week from the weigh-ins, or null with too little data. */
  weeklyRateKg: number | null;
  /** Whole weeks to the target at that trend, or null when it isn't heading there. */
  weeksToGoal: number | null;
}

/** Weights the app accepts for a goal, matching the weigh-in limit. */
export const MIN_GOAL_KG = 20;
export const MAX_GOAL_KG = 700;
/** Optional weekly pace bounds, in kg per week. */
export const MIN_PACE_KG = 0.1;
export const MAX_PACE_KG = 1.5;
/** Pace options offered in the weight goal sheet, in kg per week. */
export const PACE_PRESETS_KG = [0.25, 0.5, 0.75] as const;
/** How close counts as holding a maintenance goal. */
export const MAINTAIN_TOLERANCE_KG = 1;
/** A trend needs at least two weigh-ins this many days apart. */
export const MIN_TREND_DAYS = 3;

const DAY_MS = 86_400_000;
const dayNumber = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

export function isGoalWeight(kg: number): boolean {
  return Number.isFinite(kg) && kg >= MIN_GOAL_KG && kg <= MAX_GOAL_KG;
}

export function isGoalPace(kgPerWeek: number): boolean {
  return Number.isFinite(kgPerWeek) && kgPerWeek >= MIN_PACE_KG && kgPerWeek <= MAX_PACE_KG;
}

/** Stored JSON back to a goal, or null when it is missing or out of range. */
export function parseWeightGoal(raw: unknown): WeightGoal | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { startWeightKg, targetWeightKg, weeklyPaceKg } = raw as Record<string, unknown>;
  if (typeof startWeightKg !== 'number' || typeof targetWeightKg !== 'number') return null;
  if (!isGoalWeight(startWeightKg) || !isGoalWeight(targetWeightKg)) return null;
  const pace = typeof weeklyPaceKg === 'number' && isGoalPace(weeklyPaceKg) ? weeklyPaceKg : undefined;
  return pace === undefined ? { startWeightKg, targetWeightKg } : { startWeightKg, targetWeightKg, weeklyPaceKg: pace };
}

/**
 * Least-squares slope through the weigh-ins, in kg per week. A fitted line
 * reads through day-to-day water swings that a first-to-last delta would not.
 */
export function weeklyRate(logs: readonly WeighIn[]): number | null {
  if (logs.length < 2) return null;
  const xs = logs.map((log) => dayNumber(log.dateKey));
  if (Math.max(...xs) - Math.min(...xs) < MIN_TREND_DAYS) return null;
  const meanX = xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const meanY = logs.reduce((sum, log) => sum + log.weightKg, 0) / logs.length;
  let covariance = 0;
  let variance = 0;
  logs.forEach((log, index) => {
    covariance += (xs[index] - meanX) * (log.weightKg - meanY);
    variance += (xs[index] - meanX) ** 2;
  });
  return (covariance / variance) * 7;
}

export function goalProgress(goal: WeightGoal, currentKg: number, logs: readonly WeighIn[] = []): GoalProgress {
  const { startWeightKg: start, targetWeightKg: target } = goal;
  const direction: GoalDirection = target < start ? 'lose' : target > start ? 'gain' : 'maintain';
  const weeklyRateKg = weeklyRate(logs);

  if (direction === 'maintain') {
    const reached = Math.abs(currentKg - target) <= MAINTAIN_TOLERANCE_KG;
    return {
      direction,
      progressPercent: reached ? 100 : 0,
      remainingKg: reached ? 0 : Math.abs(currentKg - target),
      reached,
      weeklyRateKg,
      weeksToGoal: null,
    };
  }

  const towardTarget = direction === 'lose' ? 1 : -1;
  const remaining = (currentKg - target) * towardTarget;
  const reached = remaining <= 0;
  const progressPercent = Math.max(0, Math.min(100, ((start - currentKg) / (start - target)) * 100));
  const pace = weeklyRateKg === null ? 0 : -weeklyRateKg * towardTarget;
  return {
    direction,
    progressPercent: reached ? 100 : progressPercent,
    remainingKg: reached ? 0 : remaining,
    reached,
    weeklyRateKg,
    weeksToGoal: !reached && pace > 0 ? Math.ceil(remaining / pace) : null,
  };
}
