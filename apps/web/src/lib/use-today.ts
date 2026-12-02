'use client';

import { useEffect, useState } from 'react';
import { localTodayKey } from './format';

/** The local civil date; rolls over at midnight and when the tab regains focus. */
export function useToday() {
  const [today, setToday] = useState(() => localTodayKey());
  useEffect(() => {
    const sync = () => setToday(localTodayKey());
    const interval = window.setInterval(sync, 60_000);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return today;
}
