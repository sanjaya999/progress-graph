/** What the Analytics page loads: the last 90 days for the map, the range of the graphs, and a day or week that neither holds. */
import type { AnalyticsRange } from '@progress-graph/core';
import { useEffect, useRef, useState } from 'react';

import { knows, periodBounds } from '../../lib/analyticsView';
import type { Period } from '../../lib/analyticsView';
import { api } from '../../lib/api';
import type { Analytics } from '../../lib/api';
import { useResource, useWhen } from '../../lib/hooks';
import type { Resource } from '../../lib/hooks';

/** The last 90 days of everything, or of one collection. */
export const useMap = (today: string, collectionId: string | undefined): Resource<Analytics> =>
  useResource(
    `analytics:${today}:90d:${collectionId ?? 'all'}`,
    () => api.analytics({ range: '90d', collectionId, dateKey: today }),
    { keepPrevious: true },
  );

export interface Span {
  data: Analytics;
  range: AnalyticsRange;
  collectionId: string | undefined;
}

/** The answer for a range. While the next one loads the last stays, with `waiting`; undefined when there is none to show. */
export function useSpan(today: string, range: AnalyticsRange, collectionId: string | undefined, map: Resource<Analytics>) {
  // The map's days are those of 90D already.
  const other = useWhen(
    range === '90d' ? null : `analytics:${today}:${range}:${collectionId ?? 'all'}`,
    () => api.analytics({ range, collectionId, dateKey: today }),
  );
  const source = range === '90d' ? map : other;
  const ready = range === '90d' && map.placeholder ? undefined : source.data;
  const last = useRef<Span>();
  if (ready && last.current?.data !== ready) last.current = { data: ready, range, collectionId };
  return {
    // After an error nothing may pass for what was asked.
    span: ready ? last.current : source.error ? undefined : last.current,
    waiting: !ready,
    syncedAt: source.lastSyncedAt,
    error: source.error,
    reload: source.reload,
  };
}

/** A finger that slides over the map passes many days; the server is asked about the one it stays on. */
const REST_MS = 300;

/** The answer that holds a chosen day or week: the map's own where it can, else one asked for. Undefined until it is here. */
export function usePeriod(today: string, period: Period | null, collectionId: string | undefined, map: Analytics | undefined) {
  const bounds = period ? periodBounds(period, today) : null;
  const known = !bounds ? null : map ? knows(map, bounds) : { days: false, notes: false };
  const key = period && bounds && known && !known.notes ? `analytics:${today}:${period.mode}:${bounds.start}:${collectionId ?? 'all'}` : null;
  const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(key), REST_MS);
    return () => clearTimeout(timer);
  }, [key]);
  // 30 days ending just after the period always cover a whole week, and its notes.
  const more = useWhen(key !== null && asked === key ? key : null, () => api.analytics({ range: '30d', collectionId, dateKey: bounds!.asOf }));
  const answer = key === null ? undefined : (asked === key && more.data) || undefined;
  return {
    /** Scores, food and weight. */
    days: known?.days ? map : answer,
    notes: known?.notes ? map : answer,
    error: key === null ? null : more.error,
    reload: more.reload,
  };
}
