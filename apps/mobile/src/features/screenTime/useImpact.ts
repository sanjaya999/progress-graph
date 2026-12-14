/** Compare only finished days, using one read of the account for both charts. */
import { useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { dailyCompletion, dateKeyOf, impact } from '../../lib/screenTime';
import type { DaySummary, Impact } from '../../lib/screenTime';
import type { Nights } from '../../lib/sleep';
import { useGoalLinks } from '../../lib/goalLinks';

interface Comparisons {
  phone: Impact | null;
  sleep: Impact | null;
}

export function useImpact(history: Record<string, DaySummary>, nights: Nights, limitMs: number | null, now: number) {
  const links = useGoalLinks();
  const [state, setState] = useState<Comparisons | null>(null);
  useEffect(() => {
    let live = true;
    const keys = [...new Set([...Object.keys(history), ...Object.keys(nights)])].filter((key) => key < dateKeyOf(now)).sort();
    if (!keys.length) {
      setState({ phone: null, sleep: null });
      return;
    }
    Promise.all([api.goals.list({ includeArchived: true }), api.checkIns.list(keys[0], keys[keys.length - 1])])
      .then(([{ goals }, { checkIns }]) => {
        const independent = goals.filter((goal) => !links.some((link) =>
          link.goalId === goal.id && ['screen', 'sleep', 'bedtime'].includes(link.source.kind),
        ));
        const completion = dailyCompletion(independent, checkIns, keys, null);
        if (live) setState({
          phone: impact(history, completion, limitMs),
          sleep: impact(nights, completion, 7 * 3_600_000),
        });
      })
      .catch(() => {
        if (live) setState(null);
      });
    return () => {
      live = false;
    };
  }, [history, nights, limitMs, now, links]);
  return state;
}
