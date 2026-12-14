/** All-time current and best streak, overall or for one collection. */
import type { CollectionSummary } from '@progress-graph/core';

import { useMemo } from 'react';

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

  let current: number | null = null;
  let best = 0;
  if (collectionId) {
    const found = collections?.find((c) => c.id === collectionId);
    if (found) [current, best] = [found.streakDays, found.bestStreakDays];
  } else if (overall.data) {
    const { streakDays, bestStreakDays } = overall.data;
    [current, best] = [streakDays, bestStreakDays ?? streakDays];
  }
  // A stable object lets the memoized chart skip renders that change nothing.
  const streak = useMemo(() => (current === null ? null : { current, best }), [current, best]);
  return { streak, reload: overall.reload };
}
