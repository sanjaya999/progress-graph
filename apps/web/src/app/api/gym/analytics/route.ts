import {
  addDays, computeExerciseProgress, computeGymSummary, computeLoggedExercises, computeMuscleDistribution,
  computeWeeklyVolume, flattenSessionSets, getLastSessionSetsByExercise, gymAnalyticsQuerySchema,
} from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { todayKey } from '@/lib/dates';
import { listWorkouts } from '@/lib/gym';
import { json, preflight, readQuery } from '@/lib/http';

const RANGE_DAYS = { '30d': 30, '90d': 90 } as const;
const WEEKLY_VOLUME_WEEKS = 12;

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { exerciseId, range, dateKey } = readQuery(request, gymAnalyticsQuerySchema);
  const today = dateKey ?? todayKey();
  const workouts = await listWorkouts(userId);
  const allSets = flattenSessionSets(workouts);

  const rangeStart = range === 'all' ? undefined : addDays(today, 1 - RANGE_DAYS[range]);
  const rangeSets = rangeStart === undefined ? allSets : allSets.filter((set) => set.dateKey >= rangeStart);

  let exerciseProgress = null;
  if (exerciseId) {
    // Chart points follow the selected range; personal records are all-time.
    const { points } = computeExerciseProgress(rangeSets, exerciseId);
    const { personalRecords } = computeExerciseProgress(allSets, exerciseId);
    exerciseProgress = { exerciseId, points, personalRecords };
  }

  return json({
    summary: computeGymSummary(workouts, today),
    weeklyVolume: computeWeeklyVolume(workouts, WEEKLY_VOLUME_WEEKS, today),
    muscleDistribution: computeMuscleDistribution(rangeSets),
    previousByExercise: getLastSessionSetsByExercise(workouts),
    exerciseProgress,
    loggedExercises: computeLoggedExercises(allSets),
  });
});
