'use client';

import { displayWeight } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { api } from '@/lib/api-client';
import type { ExerciseRecord, GymAnalyticsResponse, GymRange, WorkoutRecord } from '@/lib/api-client';
import { formatAmount, formatNumber } from '@/lib/format';
import { invalidate, useApi } from '@/lib/use-api';

export const GYM_PREFIX = 'gym:';

export function useGymAnalytics(dateKey: string, range: GymRange = '90d', exerciseId?: string | null) {
  return useApi<GymAnalyticsResponse>(
    `gym:analytics:${range}:${exerciseId ?? 'none'}:${dateKey}`,
    () => api.gym.analytics({ range, dateKey, ...(exerciseId ? { exerciseId } : {}) }),
  );
}

export function useWorkouts(limit = 30) {
  const query = useApi<{ workouts: WorkoutRecord[] }>(`gym:workouts:${limit}`, () => api.gym.workouts({ limit }));
  return { ...query, workouts: query.data?.workouts ?? [] };
}

/** Full catalog (custom first); search and filters run client-side for instant feedback. */
export function useExercises(enabled = true) {
  const query = useApi<{ exercises: ExerciseRecord[] }>(enabled ? 'gym:exercises' : null, () => api.gym.exercises());
  return { ...query, exercises: query.data?.exercises ?? [] };
}

export function refreshGym() {
  return invalidate(GYM_PREFIX);
}

/* ---------------------------- Unit display ---------------------------- */

/** `80` / `176.4` — a weight in the display unit, without the unit label. */
export function weightValue(kg: number, unit: WeightUnit, digits = 1) {
  return formatAmount(displayWeight(kg, unit), digits);
}

/** `80 kg` / `176.4 lb` */
export function weightText(kg: number, unit: WeightUnit, digits = 1) {
  return `${weightValue(kg, unit, digits)} ${unit}`;
}

/** Large volumes with separators and a compact `k` suffix past 100k: `12,450` / `184k`. */
export function volumeValue(kg: number, unit: WeightUnit) {
  const value = displayWeight(kg, unit);
  if (value >= 100_000) return `${formatNumber(value / 1000)}k`;
  return formatNumber(value);
}

/** Display-unit value for an input field (blank-safe). */
export function inputWeight(kg: number, unit: WeightUnit) {
  return String(Number(displayWeight(kg, unit).toFixed(unit === 'lb' ? 1 : 2)));
}
