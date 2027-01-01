/** Today's answers, and what they add to the index before the chart's own numbers hold them. */
import type { Goal } from '@progress-graph/core';
import { useEffect, useRef, useState } from 'react';

import type { Analytics, ServerCheckIn } from '../../lib/api';
import type { Resource } from '../../lib/hooks';
import { missingPoints, settleMoves } from '../../lib/indexMoves';
import type { IndexMove } from '../../lib/indexMoves';
import { subscribeInvalidation } from '../../lib/sync';
import { useCheckInWriter, withCheckIn } from '../useCheckInWriter';
import { worth } from './TodayGoals';

interface GoalsDay {
  goals: Goal[];
  checkIns?: ServerCheckIn[];
}

export function useIndexMoves<T extends GoalsDay>(goals: Resource<T>, chart: Resource<Analytics>, dateKey: string) {
  const [moves, setMoves] = useState<readonly IndexMove[]>([]);
  useEffect(() => subscribeInvalidation((ops) => setMoves((all) => settleMoves(all, ops, Date.now()))), []);

  // While another range loads, the chart on screen is still the one from before.
  const confirmed = useRef(chart.lastSyncedAt);
  if (!chart.placeholder) confirmed.current = chart.lastSyncedAt;

  // A failed write rolls back through the closure it started with, so what stands now is read from here.
  const latest = useRef({ goals: goals.data?.goals ?? [], checkIns: goals.data?.checkIns ?? [] });
  latest.current = { goals: goals.data?.goals ?? [], checkIns: goals.data?.checkIns ?? [] };

  const answer = useCheckInWriter({
    today: dateKey,
    rows: goals.data?.checkIns ?? [],
    apply: (goalId, periodKey, next) => {
      const { goals: all, checkIns } = latest.current;
      const goal = all.find((candidate) => candidate.id === goalId);
      const before = checkIns.find((row) => row.goalId === goalId && row.periodKey === periodKey);
      latest.current = { goals: all, checkIns: withCheckIn(checkIns, goalId, periodKey, next) };
      if (goal) {
        const points = worth(goal, next?.status) - worth(goal, before?.status);
        setMoves((given) => [...given, { goalId, periodKey, status: next?.status, points, settledAt: null }]);
      }
      goals.mutate((data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goalId, periodKey, next) }));
    },
  });

  return { answer, unsent: missingPoints(moves, confirmed.current) };
}
