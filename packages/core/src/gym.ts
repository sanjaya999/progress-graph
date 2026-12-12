import { addDays, getIsoWeekKey, getPeriodEndDateKey } from './periods';
import type {
  DatedWorkoutSet, ExercisePersonalRecords, ExerciseProgress, ExerciseProgressPoint, MuscleDistributionPoint,
  MuscleGroup, PreviousExerciseSets, VariationComparison, VariationStats, WeeklyVolumePoint, WeightUnit,
  WorkoutSessionWithSets, WorkoutSet, WorkoutVariation,
} from './types';

/** Exact international avoirdupois pound conversion factor. */
export const KG_TO_LB = 2.20462262185;

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  // Adding EPSILON avoids binary artifacts like 1.005 rounding down.
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Unrounded conversion so kg <-> lb round-trips are lossless. */
export function kgToLb(kg: number): number {
  return kg * KG_TO_LB;
}

/** Unrounded conversion so kg <-> lb round-trips are lossless. */
export function lbToKg(lb: number): number {
  return lb / KG_TO_LB;
}

/** Convert canonical kilograms into the display unit, rounded to 2 decimals. */
export function displayWeight(kg: number, unit: WeightUnit): number {
  return round(unit === 'lb' ? kgToLb(kg) : kg);
}

/** Human-readable weight, e.g. `80 kg` or `176.37 lb`. */
export function formatWeight(kg: number, unit: WeightUnit): string {
  return `${displayWeight(kg, unit)} ${unit}`;
}

/** Convert a value entered in the user's display unit into canonical kilograms. */
export function toKg(value: number, unit: WeightUnit): number {
  return unit === 'lb' ? lbToKg(value) : value;
}

/** Epley estimated one-rep max, rounded to 2 decimals. */
export function estimate1RM(weightKg: number, reps: number): number {
  return round(reps <= 1 ? weightKg : weightKg * (1 + reps / 30));
}

export function setVolumeKg(set: Pick<WorkoutSet, 'weightKg' | 'reps'>): number {
  return set.weightKg * set.reps;
}

function workingSets<T extends Pick<WorkoutSet, 'isWarmup'>>(sets: readonly T[]): T[] {
  return sets.filter((set) => !set.isWarmup);
}

/** Totals for a single workout session. Warm-up sets are excluded. */
export function summarizeWorkoutSets(sets: readonly WorkoutSet[]) {
  const working = workingSets(sets);
  return {
    totalVolumeKg: round(working.reduce((total, set) => total + setVolumeKg(set), 0)),
    workingSetsCount: working.length,
  };
}

/** Flatten sessions into sets tagged with their session date and ID. */
export function flattenSessionSets(sessions: readonly WorkoutSessionWithSets[]): DatedWorkoutSet[] {
  return sessions.flatMap((session) => session.sets.map((set) => ({
    ...set,
    sessionId: set.sessionId ?? session.id,
    dateKey: session.dateKey,
    ...(session.variationId !== undefined && { variationId: session.variationId }),
  })));
}

const EMPTY_RECORDS: ExercisePersonalRecords = {
  maxWeightKg: 0,
  maxEstimated1RMKg: 0,
  maxSessionVolumeKg: 0,
  totalSets: 0,
};

/**
 * Per-day progress for one exercise from working sets (warm-ups excluded).
 * Multiple sessions on the same day are merged into one point.
 */
export function computeExerciseProgress(sets: readonly DatedWorkoutSet[], exerciseId: string): ExerciseProgress {
  const byDate = new Map<string, DatedWorkoutSet[]>();
  for (const set of sets) {
    if (set.exerciseId !== exerciseId || set.isWarmup) continue;
    const bucket = byDate.get(set.dateKey);
    if (bucket) bucket.push(set);
    else byDate.set(set.dateKey, [set]);
  }

  const points: ExerciseProgressPoint[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, daySets]) => ({
      dateKey,
      ...variationOfBestSet(daySets),
      topWeightKg: round(Math.max(...daySets.map((set) => set.weightKg))),
      estimated1RMKg: Math.max(...daySets.map((set) => estimate1RM(set.weightKg, set.reps))),
      totalVolumeKg: round(daySets.reduce((total, set) => total + setVolumeKg(set), 0)),
      bestReps: Math.max(...daySets.map((set) => set.reps)),
      setCount: daySets.length,
    }));

  const personalRecords = points.reduce<ExercisePersonalRecords>((records, point) => ({
    maxWeightKg: Math.max(records.maxWeightKg, point.topWeightKg),
    maxEstimated1RMKg: Math.max(records.maxEstimated1RMKg, point.estimated1RMKg),
    maxSessionVolumeKg: Math.max(records.maxSessionVolumeKg, point.totalVolumeKg),
    totalSets: records.totalSets + point.setCount,
  }), EMPTY_RECORDS);

  return { points, personalRecords };
}

function variationOfBestSet(sets: readonly DatedWorkoutSet[]): { variationId?: string | null } {
  const best = sets.reduce((top, set) => (estimate1RM(set.weightKg, set.reps) > estimate1RM(top.weightKg, top.reps) ? set : top));
  return best.variationId === undefined ? {} : { variationId: best.variationId };
}

function isoWeekStart(dateKey: string): string {
  return addDays(getPeriodEndDateKey(dateKey, 'weekly'), -6);
}

/**
 * Weekly training volume for the `weeks` ISO weeks ending with the week of
 * `endDateKey` (defaults to the latest session). Empty weeks are zero-filled.
 */
export function computeWeeklyVolume(
  sessions: readonly WorkoutSessionWithSets[],
  weeks = 12,
  endDateKey?: string,
): WeeklyVolumePoint[] {
  if (!Number.isSafeInteger(weeks) || weeks < 0) throw new RangeError('Weeks must be a nonnegative integer');
  const anchor = endDateKey ?? sessions.reduce<string | undefined>(
    (latest, session) => (latest === undefined || session.dateKey > latest ? session.dateKey : latest),
    undefined,
  );
  if (anchor === undefined || weeks === 0) return [];

  const lastWeekStart = isoWeekStart(anchor);
  const points = new Map<string, WeeklyVolumePoint>();
  for (let index = weeks - 1; index >= 0; index--) {
    const weekStartDateKey = addDays(lastWeekStart, -7 * index);
    const weekKey = getIsoWeekKey(weekStartDateKey);
    points.set(weekKey, { weekKey, weekStartDateKey, totalVolumeKg: 0, sessionCount: 0, totalSets: 0 });
  }

  for (const session of sessions) {
    const point = points.get(getIsoWeekKey(session.dateKey));
    if (!point) continue;
    const { totalVolumeKg, workingSetsCount } = summarizeWorkoutSets(session.sets);
    point.sessionCount += 1;
    point.totalSets += workingSetsCount;
    point.totalVolumeKg = round(point.totalVolumeKg + totalVolumeKg);
  }
  return [...points.values()];
}

/** Working-set share per muscle group, sorted by set count (descending). */
export function computeMuscleDistribution(sets: readonly WorkoutSet[]): MuscleDistributionPoint[] {
  const working = workingSets(sets);
  const groups = new Map<MuscleGroup, { sets: number; volumeKg: number }>();
  for (const set of working) {
    const group = groups.get(set.muscleGroup) ?? { sets: 0, volumeKg: 0 };
    group.sets += 1;
    group.volumeKg += setVolumeKg(set);
    groups.set(set.muscleGroup, group);
  }
  return [...groups.entries()]
    .map(([muscleGroup, group]) => ({
      muscleGroup,
      sets: group.sets,
      volumeKg: round(group.volumeKg),
      percent: round((group.sets / working.length) * 100, 1),
    }))
    .sort((a, b) => b.sets - a.sets || b.volumeKg - a.volumeKg || a.muscleGroup.localeCompare(b.muscleGroup));
}

function compareSessionsNewestFirst(a: WorkoutSessionWithSets, b: WorkoutSessionWithSets): number {
  return b.dateKey.localeCompare(a.dateKey) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
}

/**
 * The most recent session's working sets for each exercise, so a logger can show
 * `Prev: 80 kg × 8`. Pass `excludeSessionId` to ignore the session being edited.
 */
export function getLastSessionSetsByExercise(
  sessions: readonly WorkoutSessionWithSets[],
  options: { excludeSessionId?: string } = {},
): Record<string, PreviousExerciseSets> {
  const previous: Record<string, PreviousExerciseSets> = {};
  const ordered = [...sessions].sort(compareSessionsNewestFirst);
  for (const session of ordered) {
    if (session.id === options.excludeSessionId) continue;
    const byExercise = new Map<string, WorkoutSet[]>();
    for (const set of workingSets(session.sets)) {
      if (Object.hasOwn(previous, set.exerciseId)) continue;
      const bucket = byExercise.get(set.exerciseId);
      if (bucket) bucket.push(set);
      else byExercise.set(set.exerciseId, [set]);
    }
    const warmupsByExercise = new Map<string, WorkoutSet[]>();
    for (const set of session.sets) {
      if (!set.isWarmup || Object.hasOwn(previous, set.exerciseId)) continue;
      const bucket = warmupsByExercise.get(set.exerciseId);
      if (bucket) bucket.push(set);
      else warmupsByExercise.set(set.exerciseId, [set]);
    }
    for (const [exerciseId, sets] of byExercise) {
      const warmups = (warmupsByExercise.get(exerciseId) ?? [])
        .sort((a, b) => a.setNumber - b.setNumber)
        .map(({ weightKg, reps }) => ({ weightKg, reps }));
      previous[exerciseId] = {
        dateKey: session.dateKey,
        sessionId: session.id,
        sets: [...sets]
          .sort((a, b) => a.setNumber - b.setNumber)
          .map(({ weightKg, reps }) => ({ weightKg, reps })),
        ...(warmups.length > 0 ? { warmups } : {}),
      };
    }
  }
  return previous;
}

/**
 * Consecutive ISO weeks with at least one workout, ending at the current week.
 * An empty current week does not break the streak until it has passed.
 */
export function computeWorkoutStreakWeeks(dateKeys: readonly string[], todayDateKey: string): number {
  const weeks = new Set(dateKeys.map(getIsoWeekKey));
  let cursor = isoWeekStart(todayDateKey);
  if (!weeks.has(getIsoWeekKey(cursor))) cursor = addDays(cursor, -7);
  let streak = 0;
  while (weeks.has(getIsoWeekKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -7);
  }
  return streak;
}

export interface GymSummary {
  totalWorkouts: number;
  totalSets: number;
  totalVolumeKg: number;
  thisWeekWorkouts: number;
  streakWeeks: number;
}

export function computeGymSummary(sessions: readonly WorkoutSessionWithSets[], todayDateKey: string): GymSummary {
  const thisWeek = getIsoWeekKey(todayDateKey);
  let totalSets = 0;
  let totalVolumeKg = 0;
  let thisWeekWorkouts = 0;
  for (const session of sessions) {
    const summary = summarizeWorkoutSets(session.sets);
    totalSets += summary.workingSetsCount;
    totalVolumeKg += summary.totalVolumeKg;
    if (getIsoWeekKey(session.dateKey) === thisWeek) thisWeekWorkouts += 1;
  }
  return {
    totalWorkouts: sessions.length,
    totalSets,
    totalVolumeKg: round(totalVolumeKg),
    thisWeekWorkouts,
    streakWeeks: computeWorkoutStreakWeeks(sessions.map((session) => session.dateKey), todayDateKey),
  };
}

export interface LoggedExerciseSummary {
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: WorkoutSet['equipment'];
  lastDateKey: string;
  bestWeightKg: number;
  estimated1RMKg: number;
  totalSets: number;
}

/** One row per exercise with working sets, most recently trained first. */
export function computeLoggedExercises(sets: readonly DatedWorkoutSet[]): LoggedExerciseSummary[] {
  const byExercise = new Map<string, LoggedExerciseSummary>();
  for (const set of workingSets(sets)) {
    const current = byExercise.get(set.exerciseId);
    const oneRm = estimate1RM(set.weightKg, set.reps);
    if (!current) {
      byExercise.set(set.exerciseId, {
        exerciseId: set.exerciseId,
        exerciseName: set.exerciseName,
        muscleGroup: set.muscleGroup,
        equipment: set.equipment,
        lastDateKey: set.dateKey,
        bestWeightKg: round(set.weightKg),
        estimated1RMKg: oneRm,
        totalSets: 1,
      });
      continue;
    }
    if (set.dateKey >= current.lastDateKey) {
      // Keep the most recent snapshot of the exercise's display metadata.
      current.lastDateKey = set.dateKey;
      current.exerciseName = set.exerciseName;
      current.muscleGroup = set.muscleGroup;
      current.equipment = set.equipment;
    }
    current.bestWeightKg = Math.max(current.bestWeightKg, round(set.weightKg));
    current.estimated1RMKg = Math.max(current.estimated1RMKg, oneRm);
    current.totalSets += 1;
  }
  return [...byExercise.values()].sort((a, b) => b.lastDateKey.localeCompare(a.lastDateKey)
    || a.exerciseName.localeCompare(b.exerciseName));
}

/** How split labels match: ignoring case, surrounding spaces and repeated inner spaces. */
export function splitKey(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Per-variation volume for one split. A session counts for its variation, or for
 * "no variation" (`variationId: null`) when it has none and is titled like the
 * split. Sessions of one variation on the same date are one training day.
 * Variations come in their saved order; "no variation" is last and only listed
 * when it has days.
 */
export function computeVariationComparison(
  sessions: readonly WorkoutSessionWithSets[],
  variations: ReadonlyArray<Pick<WorkoutVariation, 'id' | 'split' | 'name' | 'position'>>,
  split: string,
): VariationComparison {
  const key = splitKey(split);
  const own = variations.filter((variation) => splitKey(variation.split) === key)
    .sort((a, b) => a.position - b.position);
  const days = new Map<string | null, Map<string, number>>(own.map((variation) => [variation.id, new Map()]));
  for (const session of sessions) {
    const id = session.variationId ?? null;
    if (id === null ? splitKey(session.title) !== key : !days.has(id)) continue;
    const { totalVolumeKg, workingSetsCount } = summarizeWorkoutSets(session.sets);
    if (workingSetsCount === 0) continue;
    const bucket = days.get(id) ?? new Map<string, number>();
    bucket.set(session.dateKey, round((bucket.get(session.dateKey) ?? 0) + totalVolumeKg));
    days.set(id, bucket);
  }

  const stats = (variationId: string | null, name: string | null): VariationStats => {
    const series = [...(days.get(variationId) ?? new Map<string, number>()).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, volumeKg]) => ({ dateKey, volumeKg }));
    const first = series[0];
    const last = series.at(-1);
    return {
      variationId,
      name,
      sessionCount: series.length,
      lastDateKey: last?.dateKey ?? null,
      averageVolumeKg: series.length ? round(series.reduce((total, point) => total + point.volumeKg, 0) / series.length) : 0,
      changePercent: first && last && series.length > 1 && first.volumeKg > 0
        ? round(((last.volumeKg - first.volumeKg) / first.volumeKg) * 100, 1)
        : null,
      series,
    };
  };

  return {
    split,
    variations: [
      ...own.map((variation) => stats(variation.id, variation.name)),
      ...(days.has(null) ? [stats(null, null)] : []),
    ],
  };
}
