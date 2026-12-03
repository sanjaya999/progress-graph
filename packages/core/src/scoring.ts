import {
  addDays,
  formatPeriodLabel,
  getDateKeysInRange,
  getPeriodEndDateKey,
  getPeriodKeyForCadence,
  getPeriodStartDateKey,
  isPeriodClosed,
} from './periods';
import type {
  AnalyticsRange,
  Cadence,
  CadenceBreakdown,
  CalorieLog,
  CheckIn,
  CheckInStatus,
  Collection,
  CollectionSummary,
  DailyNutritionSummary,
  Goal,
  HeatmapCell,
  MomentumPoint,
  NutritionTarget,
  OutcomeDistribution,
  RecordedCheckInStatus,
  ScoredMomentumPoint,
  TrendSummary,
  WaterLog,
  WeekdayPatternPoint,
  WeightLog,
  WeightPoint,
} from './types';

export const STATUS_SCORE_FACTOR = {
  done: 1,
  semi_done: 0.5,
  not_done: 0,
} as const satisfies Record<RecordedCheckInStatus, number>;

export const STATUS_MOMENTUM_MULTIPLIER = {
  done: 1,
  semi_done: 0,
  not_done: -1,
} as const satisfies Record<RecordedCheckInStatus, number>;

const BASELINE_INDEX = 100;
const CADENCES = ['daily', 'weekly', 'monthly'] as const;
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const;
const COUNT_FIELDS = {
  done: 'doneCount',
  semi_done: 'semiDoneCount',
  not_done: 'notDoneCount',
  pending: 'pendingCount',
} as const;

const WEIGHT_FIELDS = { done: 'doneWeight', semi_done: 'semiDoneWeight', not_done: 'notDoneWeight' } as const;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_IN_WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

type OutcomeWeights = Pick<ScoredMomentumPoint, 'doneWeight' | 'semiDoneWeight' | 'notDoneWeight'>;
type ScoreTotals = Omit<CadenceBreakdown, 'completionRate'> & { outcomeWeights: OutcomeWeights };

export interface ComputeMomentumOptions {
  goals: readonly Goal[];
  checkIns: readonly CheckIn[];
  endDateKey: string;
  range: AnalyticsRange;
  cadenceFilter?: Cadence | 'all';
  /** Attribute selected cadences to their effective dates for daily views. */
  dailyAxis?: boolean;
  /** Civil date used to decide closure. Defaults to endDateKey for repeatable snapshots. */
  todayDateKey?: string;
}

function emptyTotals(): ScoreTotals {
  return {
    delta: 0,
    doneCount: 0,
    semiDoneCount: 0,
    notDoneCount: 0,
    pendingCount: 0,
    totalWeight: 0,
    earnedWeight: 0,
    outcomeWeights: { doneWeight: 0, semiDoneWeight: 0, notDoneWeight: 0 },
  };
}

function recordScore(totals: ScoreTotals, status: CheckInStatus, weight: number): void {
  totals[COUNT_FIELDS[status]]++;
  if (status === 'pending') return;
  totals.delta += weight * STATUS_MOMENTUM_MULTIPLIER[status];
  totals.earnedWeight += weight * STATUS_SCORE_FACTOR[status];
  totals.totalWeight += weight;
  totals.outcomeWeights[WEIGHT_FIELDS[status]] += weight;
}

function withCompletionRate({ outcomeWeights, ...totals }: ScoreTotals): CadenceBreakdown {
  return {
    ...totals,
    completionRate: totals.totalWeight > 0
      ? (totals.earnedWeight * 100) / totals.totalWeight
      : null,
  };
}

function earlier(first: string, second: string): string {
  return first < second ? first : second;
}

function later(first: string, second: string): string {
  return first > second ? first : second;
}

// Date keys and ISO timestamps both preserve their supplied civil day in the prefix.
function dayOf(timestamp: string): string {
  return timestamp.slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

/**
 * Each chart starts at 100. A 7/30/90-day range includes its end date; all-time
 * starts at the earliest selected goal's creation date. A weekly or monthly
 * chart shows one point per period overlapping that range. Missing goals
 * resolve when the period is closed and its final day is inside the window.
 *
 * In the combined chart a daily goal contributes on its date. A weekly or
 * monthly goal contributes once per period, on its check-in's creation date
 * clamped to the period (so a late backfill belongs to the period it scores),
 * or on the period's last date for an unlogged miss. When a recorded check-in
 * lacks a creation timestamp, it is placed at the latest visible date of
 * its period. Open unlogged goals appear as pending at that same position.
 *
 * Creation and archive dates are inclusive. A closed unlogged goal counts as
 * missed if it existed before the evaluation date or tracking had started by
 * then. Goals archived mid-period can still contribute a check-in attributed
 * to an active date. Empty and pending-only points have no completion rate.
 */
export function computeMomentumAndScores({
  goals,
  checkIns,
  endDateKey,
  range,
  cadenceFilter = 'all',
  dailyAxis = false,
  todayDateKey = endDateKey,
}: ComputeMomentumOptions): { points: ScoredMomentumPoint[]; summary: TrendSummary } {
  const axisCadence = dailyAxis || cadenceFilter === 'all' ? 'daily' : cadenceFilter;
  const selectedCadences = cadenceFilter === 'all' ? CADENCES : [cadenceFilter];
  const visibleThrough = earlier(endDateKey, todayDateKey);
  const goalIds = new Set(goals.map((goal) => goal.id));
  const selectedGoals = goals.filter((goal) => selectedCadences.includes(goal.cadence));
  const startDateKey = range === 'all'
    ? selectedGoals.reduce((start, goal) => earlier(start, dayOf(goal.createdAt)), endDateKey)
    : addDays(endDateKey, 1 - RANGE_DAYS[range]);

  const recordsByGoal = new Map<string, Map<string, CheckIn>>();
  let trackingStartedOn: string | undefined;
  for (const checkIn of checkIns) {
    if (!goalIds.has(checkIn.goalId)) continue;
    let records = recordsByGoal.get(checkIn.goalId);
    if (!records) {
      records = new Map();
      recordsByGoal.set(checkIn.goalId, records);
    }
    records.set(checkIn.periodKey, checkIn);

    const key = checkIn.periodKey;
    const cadence = key.length === 10 ? 'daily' : key.includes('-W') ? 'weekly' : 'monthly';
    const periodStart = getPeriodStartDateKey(key, cadence);
    if (periodStart > visibleThrough) continue;
    const recordedOn = checkIn.createdAt
      ? dayOf(checkIn.createdAt)
      : earlier(visibleThrough, getPeriodEndDateKey(periodStart, cadence));
    trackingStartedOn = trackingStartedOn ? earlier(trackingStartedOn, recordedOn) : recordedOn;
  }

  const totalsByPoint = new Map<string, ScoreTotals>();
  const lastPointKey = getPeriodKeyForCadence(endDateKey, axisCadence);
  for (let dateKey = startDateKey; dateKey <= endDateKey;) {
    const periodKey = getPeriodKeyForCadence(dateKey, axisCadence);
    totalsByPoint.set(periodKey, emptyTotals());
    if (periodKey === lastPointKey) break;
    dateKey = addDays(getPeriodEndDateKey(dateKey, axisCadence), 1);
  }

  const cadenceTotals = { daily: emptyTotals(), weekly: emptyTotals(), monthly: emptyTotals() };
  const doneDates = new Set<string>();
  const scoredDates = new Set<string>();
  for (const cadence of selectedCadences) {
    const cadenceGoals = selectedGoals.filter((goal) => goal.cadence === cadence);
    for (let dateKey = startDateKey; dateKey <= visibleThrough;) {
      const periodKey = getPeriodKeyForCadence(dateKey, cadence);
      const periodStart = getPeriodStartDateKey(periodKey, cadence);
      const periodEnd = getPeriodEndDateKey(dateKey, cadence);
      const lastVisibleDate = earlier(periodEnd, visibleThrough);
      const closed = periodEnd <= endDateKey && isPeriodClosed(periodKey, cadence, todayDateKey);

      for (const goal of cadenceGoals) {
        const createdOn = dayOf(goal.createdAt);
        if (createdOn > lastVisibleDate) continue;

        const checkIn = recordsByGoal.get(goal.id)?.get(periodKey);
        const checkInDate = checkIn?.createdAt ? dayOf(checkIn.createdAt) : undefined;
        const evaluationDate = checkInDate
          ? later(later(createdOn, periodStart), earlier(periodEnd, checkInDate))
          : lastVisibleDate;
        if (evaluationDate > lastVisibleDate) continue;
        if (goal.archivedAt && dayOf(goal.archivedAt) < evaluationDate) continue;

        let status: CheckInStatus;
        if (checkIn) {
          status = checkIn.status;
        } else if (!closed) {
          status = 'pending';
        } else if (createdOn < evaluationDate || (trackingStartedOn && trackingStartedOn <= evaluationDate)) {
          status = 'not_done';
        } else {
          continue;
        }

        const pointKey = axisCadence === 'daily' ? evaluationDate : periodKey;
        const totals = totalsByPoint.get(pointKey);
        if (!totals) continue;
        recordScore(totals, status, goal.weight);
        recordScore(cadenceTotals[cadence], status, goal.weight);
        if (status !== 'pending') scoredDates.add(evaluationDate);
        if (status === 'done') doneDates.add(evaluationDate);
      }

      if (periodEnd >= visibleThrough) break;
      dateKey = addDays(periodEnd, 1);
    }
  }

  let index = BASELINE_INDEX;
  let completionRateSum = 0;
  let completionRateCount = 0;
  let totalDone = 0;
  let totalSemiDone = 0;
  let totalNotDone = 0;
  const points: ScoredMomentumPoint[] = [];
  for (const [periodKey, totals] of totalsByPoint) {
    const score = withCompletionRate(totals);
    index += score.delta;
    if (score.completionRate !== null) {
      completionRateSum += score.completionRate;
      completionRateCount++;
    }
    totalDone += score.doneCount;
    totalSemiDone += score.semiDoneCount;
    totalNotDone += score.notDoneCount;
    points.push({ ...score, ...totals.outcomeWeights, periodKey, index, label: formatPeriodLabel(periodKey, axisCadence) });
  }

  // Count consecutive calendar dates with a done goal. An unscored today leaves
  // yesterday's streak active until today's first result or the end of the day.
  let streakDate = visibleThrough;
  if (streakDate > startDateKey && streakDate === todayDateKey && !scoredDates.has(streakDate)) {
    streakDate = addDays(streakDate, -1);
  }
  let bestStreakDays = 0;
  let streakLength = 0;
  let previousDoneDate: string | undefined;
  for (const doneDate of [...doneDates].sort()) {
    if (doneDate < startDateKey) continue;
    streakLength = previousDoneDate && daysBetween(previousDoneDate, doneDate) === 1 ? streakLength + 1 : 1;
    bestStreakDays = Math.max(bestStreakDays, streakLength);
    previousDoneDate = doneDate;
  }
  const streakDays = previousDoneDate === streakDate ? streakLength : 0;

  const netDelta = index - BASELINE_INDEX;
  return {
    points,
    summary: {
      currentIndex: index,
      startIndex: BASELINE_INDEX,
      netDelta,
      percentChange: (netDelta * 100) / BASELINE_INDEX,
      status: netDelta > 0 ? 'climbing' : netDelta < 0 ? 'declining' : 'steady',
      avgCompletionRate: completionRateCount > 0 ? completionRateSum / completionRateCount : 0,
      streakDays,
      bestStreakDays,
      totalDone,
      totalSemiDone,
      totalNotDone,
      cadenceBreakdown: {
        daily: withCompletionRate(cadenceTotals.daily),
        weekly: withCompletionRate(cadenceTotals.weekly),
        monthly: withCompletionRate(cadenceTotals.monthly),
      },
    },
  };
}

function heatmapLevel(rate: number | null): HeatmapCell['level'] {
  if (!rate) return 0;
  if (rate < 40) return 1;
  if (rate < 70) return 2;
  if (rate < 95) return 3;
  return 4;
}

/** Fill gaps in daily scoring points through the requested or latest date. */
export function computeHeatmap(points: readonly MomentumPoint[], days = 90, endDateKey?: string): HeatmapCell[] {
  const byDate = new Map<string, MomentumPoint>();
  let latestDate = '';
  for (const point of points) {
    if (point.periodKey.length !== 10) continue;
    byDate.set(point.periodKey, point);
    latestDate = later(latestDate, point.periodKey);
  }
  const end = endDateKey ?? latestDate;
  if (!end) return [];
  const availableDays = daysBetween('0000-01-01', end) + 1;
  return getDateKeysInRange(end, Math.min(days, availableDays)).map((dateKey) => {
    const point = byDate.get(dateKey);
    const completionRate = point?.completionRate ?? null;
    return {
      dateKey,
      completionRate,
      delta: point?.delta ?? 0,
      level: heatmapLevel(completionRate),
      doneCount: point?.doneCount ?? 0,
      semiDoneCount: point?.semiDoneCount ?? 0,
      notDoneCount: point?.notDoneCount ?? 0,
    };
  });
}

export function computeWeekdayPattern(points: readonly MomentumPoint[]): WeekdayPatternPoint[] {
  const totals = WEEKDAYS.map(() => ({ rateSum: 0, netDelta: 0, sampleDays: 0 }));
  for (const point of points) {
    if (point.periodKey.length !== 10 || point.completionRate === null) continue;
    const weekday = new Date(point.periodKey).getUTCDay();
    const day = totals[weekday];
    day.rateSum += point.completionRate;
    day.netDelta += point.delta;
    day.sampleDays++;
  }
  return DAYS_IN_WEEK_ORDER.map((weekday) => {
    const { rateSum, netDelta, sampleDays } = totals[weekday];
    return { weekday, label: WEEKDAYS[weekday], avgCompletionRate: sampleDays ? rateSum / sampleDays : null, netDelta, sampleDays };
  });
}

export function computeOutcomeDistribution(points: readonly ScoredMomentumPoint[]): OutcomeDistribution {
  const totals = {
    doneWeight: 0, semiDoneWeight: 0, notDoneWeight: 0,
    doneCount: 0, semiDoneCount: 0, notDoneCount: 0,
  };
  for (const point of points) {
    totals.doneWeight += point.doneWeight;
    totals.semiDoneWeight += point.semiDoneWeight;
    totals.notDoneWeight += point.notDoneWeight;
    totals.doneCount += point.doneCount;
    totals.semiDoneCount += point.semiDoneCount;
    totals.notDoneCount += point.notDoneCount;
  }
  const totalWeight = totals.doneWeight + totals.semiDoneWeight + totals.notDoneWeight;
  return {
    ...totals,
    donePercent: percentOfTarget(totals.doneWeight, totalWeight),
    semiDonePercent: percentOfTarget(totals.semiDoneWeight, totalWeight),
    notDonePercent: percentOfTarget(totals.notDoneWeight, totalWeight),
  };
}

interface ComputeCollectionOptions extends Pick<ComputeMomentumOptions, 'goals' | 'checkIns' | 'endDateKey' | 'todayDateKey' | 'range'> {
  collections: readonly Collection[];
  includeArchived?: boolean;
}

export function computeCollectionSummaries({
  collections, goals, checkIns, endDateKey, todayDateKey = endDateKey, range, includeArchived = false,
}: ComputeCollectionOptions): CollectionSummary[] {
  const snapshotDate = earlier(endDateKey, todayDateKey);
  const recordsByGoal = new Map<string, CheckIn[]>();
  for (const checkIn of checkIns) {
    const records = recordsByGoal.get(checkIn.goalId);
    if (records) records.push(checkIn);
    else recordsByGoal.set(checkIn.goalId, [checkIn]);
  }

  return collections.filter((collection) => includeArchived || !collection.archivedAt).map((collection) => {
    const { id, name, color, startDate, targetDate } = collection;
    const collectionGoals = goals.filter((goal) => goal.collectionId === id);
    const { summary } = computeMomentumAndScores({
      goals: collectionGoals,
      checkIns: collectionGoals.flatMap((goal) => recordsByGoal.get(goal.id) ?? []),
      endDateKey, todayDateKey, range,
    });
    const goalCount = collectionGoals.filter((goal) => dayOf(goal.createdAt) <= snapshotDate
      && (!goal.archivedAt || dayOf(goal.archivedAt) >= snapshotDate)).length;
    const daysTotal = startDate && targetDate ? daysBetween(startDate, targetDate) + 1 : null;
    const daysElapsed = startDate && daysTotal !== null
      ? Math.max(0, Math.min(daysTotal, daysBetween(startDate, snapshotDate) + 1))
      : null;
    return {
      id, name, color, startDate, targetDate, goalCount,
      currentIndex: summary.currentIndex,
      netDelta: summary.netDelta,
      status: summary.status,
      avgCompletionRate: summary.avgCompletionRate,
      streakDays: summary.streakDays,
      bestStreakDays: summary.bestStreakDays,
      daysTotal,
      daysElapsed,
      daysRemaining: daysTotal !== null && daysElapsed !== null ? daysTotal - daysElapsed : null,
    };
  });
}

function percentOfTarget(amount: number, target: number): number {
  return target > 0 ? (amount * 100) / target : 0;
}

/** Summarize logs already selected for one day. Target percentages can exceed 100%. */
export function computeDailyNutritionSummary(
  target: NutritionTarget,
  logs: readonly CalorieLog[],
  waterLogs: readonly WaterLog[],
): DailyNutritionSummary {
  const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const log of logs) {
    totals.calories += log.calories;
    totals.protein += log.protein;
    totals.carbs += log.carbs;
    totals.fat += log.fat;
  }
  const waterMl = waterLogs.reduce((sum, log) => sum + log.amountMl, 0);

  return {
    ...totals,
    waterMl,
    remainingCalories: Math.max(0, target.calories - totals.calories),
    surplusCalories: Math.max(0, totals.calories - target.calories),
    proteinPercent: percentOfTarget(totals.protein, target.protein),
    carbsPercent: percentOfTarget(totals.carbs, target.carbs),
    fatPercent: percentOfTarget(totals.fat, target.fat),
    waterPercent: percentOfTarget(waterMl, target.waterMl),
  };
}

/**
 * Return one reading per date, ending at the latest logged date. Same-day
 * readings use the latest timestamp, or the last input when timestamps tie
 * or are absent. Each average covers seven calendar days including the point
 * date and uses any available readings before the display range.
 */
export function computeWeightSeries(
  weightLogs: readonly WeightLog[],
  rangeDays: number,
): WeightPoint[] {
  if (!Number.isSafeInteger(rangeDays) || rangeDays < 0) {
    throw new RangeError('Weight range must be a nonnegative integer');
  }
  if (weightLogs.length === 0 || rangeDays === 0) return [];

  const readings = new Map<string, WeightLog>();
  for (const log of weightLogs) {
    const previous = readings.get(log.dateKey);
    if (!previous?.createdAt || !log.createdAt || Date.parse(log.createdAt) >= Date.parse(previous.createdAt)) {
      readings.set(log.dateKey, log);
    }
  }
  const dateKeys = [...readings.keys()].sort();
  const rangeStart = addDays(dateKeys[dateKeys.length - 1], 1 - rangeDays);
  const points: WeightPoint[] = [];
  let windowIndex = 0;
  let windowSum = 0;
  for (const [index, dateKey] of dateKeys.entries()) {
    const weightKg = readings.get(dateKey)!.weightKg;
    const windowStart = addDays(dateKey, -6);
    windowSum += weightKg;
    while (dateKeys[windowIndex] < windowStart) {
      windowSum -= readings.get(dateKeys[windowIndex])!.weightKg;
      windowIndex++;
    }
    if (dateKey >= rangeStart) {
      points.push({ dateKey, weightKg, movingAvg7d: windowSum / (index - windowIndex + 1) });
    }
  }
  return points;
}
