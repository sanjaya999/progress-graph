import type { AnalyticsRange, Cadence } from '@progress-graph/core';
import { api } from './api-client';
import type { GymRange } from './api-client';

export function goalsKey(dateKey: string, scope: string, includeArchived: boolean) {
  return `goals:${dateKey}:${scope}:${includeArchived ? 'all' : 'active'}`;
}

export const nutritionKey = (dateKey: string) => `nutrition:${dateKey}`;
export const COLLECTIONS_PREFIX = 'analytics:collections';

export const queries = {
  analytics: (dateKey: string, range: AnalyticsRange = '30d', cadence: Cadence | 'all' = 'all', collectionId?: string | null) => [
    `analytics:${range}:${cadence}:${dateKey}:${collectionId ?? 'all'}`,
    () => api.analytics.get({ range, cadence, dateKey, ...(collectionId ? { collectionId } : {}) }),
  ] as const,
  collections: (dateKey: string, range: AnalyticsRange = '30d') => [
    `${COLLECTIONS_PREFIX}:list:${range}:${dateKey}`,
    () => api.collections.list({ range, dateKey }),
  ] as const,
  goals: (dateKey: string, includeArchived = false, collectionId?: string | null) => [
    goalsKey(dateKey, collectionId ? `c-${collectionId}` : 'all', includeArchived),
    () => api.goals.list({ dateKey, includeArchived, ...(collectionId ? { collectionId } : {}) }),
  ] as const,
  gym: (dateKey: string, range: GymRange = '90d', exerciseId?: string | null) => [
    `gym:analytics:${range}:${exerciseId ?? 'none'}:${dateKey}`,
    () => api.gym.analytics({ range, dateKey, ...(exerciseId ? { exerciseId } : {}) }),
  ] as const,
  workouts: (limit = 30) => [`gym:workouts:${limit}`, () => api.gym.workouts({ limit })] as const,
  nutrition: (dateKey: string) => [nutritionKey(dateKey), () => api.nutrition.day(dateKey)] as const,
  weight: ['weight:30d', () => api.body.weight('30d')] as const,
  note: (dateKey: string) => [`note:${dateKey}`, () => api.notes.get(dateKey)] as const,
};
