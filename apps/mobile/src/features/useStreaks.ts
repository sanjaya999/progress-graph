/** All-time current and best streak, overall or for one collection. */
import type { CollectionSummary } from '@progress-graph/core';

import { api } from '../lib/api';
import { useResource } from '../lib/hooks';

export interface Streak {
  current: number;
  best: number;
}

export function useStreak(
  today: string,
  collectionId: string | undefined,
  collections: readonly CollectionSummary[] | undefined,
): { streak: Streak | null; reload: () => Promise<void> } {
  // The widget summary scores every goal over all history in one small reply.
  const overall = useResource(`streak:${today}`, () => api.widgetSummary(today));

  let streak: Streak | null = null;
  if (collectionId) {
    const found = collections?.find((c) => c.id === collectionId);
    if (found) streak = { current: found.streakDays, best: found.bestStreakDays };
  } else if (overall.data) {
    const { streakDays, bestStreakDays } = overall.data;
    streak = { current: streakDays, best: bestStreakDays ?? streakDays };
  }
  return { streak, reload: overall.reload };
}
