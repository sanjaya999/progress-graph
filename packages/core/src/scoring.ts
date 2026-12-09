import {
  addDays,
  addMonths,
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
  GhostComparison,
  GhostStatus,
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
  /** First date of the window. Overrides the start derived from range. */
  startDateKey?: string;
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
  startDateKey: startOverride,
}: ComputeMomentumOptions): { points: ScoredMomentumPoint[]; summary: TrendSummary } {
  const axisCadence = dailyAxis || cadenceFilter === 'all' ? 'daily' : cadenceFilter;
  const selectedCadences = cadenceFilter === 'all' ? CADENCES : [cadenceFilter];
  const visibleThrough = earlier(endDateKey, todayDateKey);
  const goalIds = new Set(goals.map((goal) => goal.id));
  const selectedGoals = goals.filter((goal) => selectedCadences.includes(goal.cadence));
  const startDateKey = startOverride ?? (range === 'all'
    ? selectedGoals.reduce((start, goal) => earlier(start, dayOf(goal.createdAt)), endDateKey)
    : addDays(endDateKey, 1 - RANGE_DAYS[range]));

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
  const streakDates = new Set<string>();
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
        if (status === 'done' || status === 'semi_done') streakDates.add(evaluationDate);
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
  let totalWeight = 0;
  let earnedWeight = 0;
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
    totalWeight += score.totalWeight;
    earnedWeight += score.earnedWeight;
    points.push({ ...score, ...totals.outcomeWeights, periodKey, index, label: formatPeriodLabel(periodKey, axisCadence) });
  }

  // Count consecutive calendar dates with a done or semi_done goal (only a miss breaks it).
  // An unscored today leaves yesterday's streak active until today's first result or the end of the day.
  let streakDate = visibleThrough;
  if (streakDate > startDateKey && streakDate === todayDateKey && !scoredDates.has(streakDate)) {
    streakDate = addDays(streakDate, -1);
  }
  let bestStreakDays = 0;
  let streakLength = 0;
  let previousStreakDate: string | undefined;
  for (const activeDate of [...streakDates].sort()) {
    if (activeDate < startDateKey) continue;
    streakLength = previousStreakDate && daysBetween(previousStreakDate, activeDate) === 1 ? streakLength + 1 : 1;
    bestStreakDays = Math.max(bestStreakDays, streakLength);
    previousStreakDate = activeDate;
  }
  const streakDays = previousStreakDate === streakDate ? streakLength : 0;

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
      weightedCompletionRate: totalWeight > 0 ? (earnedWeight * 100) / totalWeight : null,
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

const GHOST_LEVEL_THRESHOLD = 0.05;

function ghostStatus(lead: number): GhostStatus {
  if (Math.abs(lead) < GHOST_LEVEL_THRESHOLD) return 'level';
  return lead > 0 ? 'ahead' : 'behind';
}

/** Earned weight as a percentage of scored weight, or null when nothing is scored. */
export function weightedRate(points: readonly Pick<MomentumPoint, 'totalWeight' | 'earnedWeight'>[]): number | null {
  let total = 0;
  let earned = 0;
  for (const point of points) {
    total += point.totalWeight;
    earned += point.earnedWeight;
  }
  return total > 0 ? (earned * 100) / total : null;
}

/**
 * Score the window just before the current one and align it with the current
 * points by offset. A daily axis shifts by the range length, a weekly axis by
 * whole weeks, and a monthly axis by calendar months, so the windows never
 * overlap. The ghost window lies wholly in the past, so it is scored as of
 * the day after its last date and an unlogged goal there is a miss. Points
 * before the earliest selected goal active in the ghost window have no index,
 * and the lead, scores and day tally cover only the offsets both windows
 * share. On the daily axis an unlogged today is skipped, so a morning is
 * compared with the previous full day.
 */
export function computeGhostComparison(
  options: ComputeMomentumOptions & { current: readonly ScoredMomentumPoint[] },
): GhostComparison {
  const { current, range, endDateKey, cadenceFilter = 'all', dailyAxis = false, goals } = options;
  if (range === 'all') return { available: false, reason: 'all_range' };
  const noHistory = { available: false, reason: 'no_history' } as const;
  const n = current.length;
  if (n === 0) return noHistory;

  const axisCadence = dailyAxis || cadenceFilter === 'all' ? 'daily' : cadenceFilter;
  const shift = axisCadence === 'daily'
    ? { unit: 'day' as const, amount: RANGE_DAYS[range] }
    : { unit: axisCadence === 'weekly' ? 'week' as const : 'month' as const, amount: n };
  const shiftBack = (dateKey: string) => shift.unit === 'month'
    ? addMonths(dateKey, -shift.amount)
    : addDays(dateKey, -(shift.unit === 'week' ? 7 * shift.amount : shift.amount));

  let startDateKey: string;
  let ghostEnd: string;
  let ghost: ReturnType<typeof computeMomentumAndScores>;
  try {
    startDateKey = shiftBack(options.startDateKey ?? addDays(endDateKey, 1 - RANGE_DAYS[range]));
    ghostEnd = shiftBack(endDateKey);
    ghost = computeMomentumAndScores({
      ...options, startDateKey, endDateKey: ghostEnd, todayDateKey: addDays(ghostEnd, 1),
    });
  } catch (error) {
    if (error instanceof RangeError) return noHistory;
    throw error;
  }

  const selectedCadences = cadenceFilter === 'all' ? CADENCES : [cadenceFilter];
  const firstCreatedOn = goals
    .filter((goal) => selectedCadences.includes(goal.cadence)
      && dayOf(goal.createdAt) <= ghostEnd
      && !(goal.archivedAt && dayOf(goal.archivedAt) < startDateKey))
    .reduce<string | undefined>((first, goal) => {
      const createdOn = dayOf(goal.createdAt);
      return first === undefined ? createdOn : earlier(first, createdOn);
    }, undefined);
  if (firstCreatedOn === undefined) return noHistory;
  if (!ghost.points.some((point) => point.totalWeight > 0)) return noHistory;

  const points = current.map((_, offset) => {
    const { periodKey, label, index, completionRate } = ghost.points[offset];
    const periodEnd = getPeriodEndDateKey(getPeriodStartDateKey(periodKey, axisCadence), axisCadence);
    return periodEnd < firstCreatedOn
      ? { periodKey, label, index: null, completionRate: null }
      : { periodKey, label, index, completionRate };
  });
  const firstOffset = points.findIndex((point) => point.index !== null);

  const last = current[n - 1];
  const morning = axisCadence === 'daily' && n >= 2 && last.completionRate === null && last.pendingCount > 0;
  const comparedOffset = morning ? n - 2 : n - 1;
  const ghostIndex = points[comparedOffset].index;
  if (firstOffset < 0 || ghostIndex === null) return noHistory;

  // Measure both windows from the point before the ghost's history begins, so
  // current days the ghost cannot match never count toward the lead.
  const currentBase = firstOffset > 0 ? current[firstOffset - 1].index : BASELINE_INDEX;
  const ghostBase = firstOffset > 0 ? ghost.points[firstOffset - 1].index : BASELINE_INDEX;
  const leadAt = (offset: number) => (current[offset].index - currentBase) - (ghost.points[offset].index - ghostBase);
  const currentIndex = current[comparedOffset].index;
  const lead = leadAt(comparedOffset);
  const tally = { ahead: 0, level: 0, behind: 0 };
  for (let offset = firstOffset; offset <= comparedOffset; offset++) tally[ghostStatus(leadAt(offset))]++;
  const currentScore = weightedRate(current.slice(firstOffset, comparedOffset + 1));
  const ghostScore = weightedRate(ghost.points.slice(firstOffset, comparedOffset + 1));

  return {
    available: true,
    startDateKey,
    endDateKey: ghostEnd,
    shift,
    points,
    summary: {
      comparedOffset,
      currentIndex,
      ghostIndex,
      lead,
      status: ghostStatus(lead),
      currentScore,
      ghostScore,
      scoreLead: currentScore !== null && ghostScore !== null ? currentScore - ghostScore : null,
      firstOffset,
      daysAhead: tally.ahead,
      daysLevel: tally.level,
      daysBehind: tally.behind,
    },
  };
}

/**
 * Pick round axis bounds and evenly spaced ticks. `floor` and `ceil` pin the
 * returned bounds as given; free bounds round outward to a nice step, and
 * ticks are the step's multiples between the bounds. A flat series widens by
 * one unit on each free side, and an empty one falls back to the pinned
 * bounds or 0 to 1.
 */
export function niceScale(
  values: readonly number[],
  { floor, ceil, tickCount = 4 }: { floor?: number; ceil?: number; tickCount?: number } = {},
): { min: number; max: number; ticks: number[] } {
  const finite = values.filter(Number.isFinite);
  let min = floor ?? (finite.length > 0 ? Math.min(...finite) : (ceil ?? 1) - 1);
  let max = ceil ?? (finite.length > 0 ? Math.max(...finite) : min + 1);
  if (max < min) {
    if (floor === undefined) min = max;
    else max = min;
  }
  // A span too small to resolve at this magnitude is flat. Ticks round to 12
  // significant digits, so anything finer than 1e-9 of the scale would repeat.
  const scale = Math.max(1, Math.abs(min), Math.abs(max));
  if (max - min < scale * 1e-9) {
    const pad = scale * 1e-6 > 1 ? scale * 1e-6 : 1;
    if (ceil === undefined || floor !== undefined) max += pad;
    if (floor === undefined) min -= pad;
  }
  const round = (value: number) => Number(value.toPrecision(12));
  const raw = (max - min) / Math.max(1, tickCount);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= raw) ?? 10) * magnitude;
  // Count ticks by integer multiples of the step so float drift never repeats
  // or skips one. A pin survives unless widening a flat range had to move it.
  const first = min === floor ? Math.ceil(min / step - 1e-6) : Math.floor(min / step);
  const last = max === ceil ? Math.floor(max / step + 1e-6) : Math.ceil(max / step);
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) ticks.push(round(i * step));
  return { min: min === floor ? min : round(first * step), max: max === ceil ? max : round(last * step), ticks };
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
