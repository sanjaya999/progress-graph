/** Whether a rest runs, for what shows it. The clocks themselves redraw on their own; see `useNow`. */
import { useEffect, useRef, useState } from 'react';

import type { RestPeriod } from './workoutClock';

/** Later than this after the end, the app was away and there is nothing to signal. */
const JUST_NOW_MS = 2000;

/** `onRunOut` is called once when a rest reaches its end on its own, not when it is skipped or cut short. */
export function useResting(rest: RestPeriod | null, onRunOut: () => void): boolean {
  const [, wake] = useState(0);
  const runOut = useRef(onRunOut);
  runOut.current = onRunOut;
  useEffect(() => {
    const left = rest ? rest.endsAt - Date.now() : 0;
    if (!rest || left <= 0) return;
    const timer = setTimeout(() => {
      if (Date.now() - rest.endsAt < JUST_NOW_MS) runOut.current();
      wake((count) => count + 1);
    }, left);
    return () => clearTimeout(timer);
  }, [rest]);
  return rest !== null && rest.endsAt > Date.now();
}
