/** Goal completion on calmer days against busier ones, from the kept history and the account's check-ins. */
import { useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { dailyCompletion, impact } from '../../lib/screenTime';
import type { DaySummary, Impact } from '../../lib/screenTime';
import { readLimitGoal } from './limitGoal';

export type ImpactState = { status: 'loading' } | { status: 'ready'; impact: Impact | null; days: number } | { status: 'error' };

export function useImpact(history: Record<string, DaySummary>, limitMs: number | null): ImpactState {
  const [state, setState] = useState<ImpactState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const keys = Object.keys(history).sort();
    if (!keys.length) {
      setState({ status: 'ready', impact: null, days: 0 });
      return undefined;
    }
    Promise.all([api.goals.list({ includeArchived: true }), api.checkIns.list(keys[0], keys[keys.length - 1]), readLimitGoal()])
      .then(([{ goals }, { checkIns }, link]) => {
        const completion = dailyCompletion(goals, checkIns, keys, link?.goalId ?? null);
        if (live) setState({ status: 'ready', impact: impact(history, completion, limitMs), days: completion.size });
      })
      .catch(() => {
        if (live) setState({ status: 'error' });
      });
    return () => {
      live = false;
    };
  }, [history, limitMs]);
  return state;
}
