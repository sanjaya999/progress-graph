/** Today's answers, and what they add to the index before the chart's own numbers hold them. */
import type { Goal } from '@progress-graph/core';
import { useRef, useState } from 'react';

import type { Analytics, ServerCheckIn } from '../../lib/api';
import type { Resource } from '../../lib/hooks';
import { useCheckInWriter, withCheckIn } from '../useCheckInWriter';
import { worth } from './TodayGoals';

interface GoalsDay {
  goals: Goal[];
  checkIns?: ServerCheckIn[];
}

export function useIndexMoves<T extends GoalsDay>(goals: Resource<T>, chart: Analytics | undefined, dateKey: string) {
  /** Everything answered on this page so far, in points. */
  const [moved, setMoved] = useState(0);
  // A new chart already holds the answers up to now.
  const base = useRef({ chart, moved });
  if (base.current.chart !== chart) base.current = { chart, moved };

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
      if (goal) setMoved((total) => total + worth(goal, next?.status) - worth(goal, before?.status));
      goals.mutate((data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goalId, periodKey, next) }));
    },
  });

  return { answer, unsent: moved - base.current.moved };
}
