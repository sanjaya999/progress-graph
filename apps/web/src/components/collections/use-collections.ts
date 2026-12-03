'use client';

import type { AnalyticsRange } from '@progress-graph/core';
import { api } from '@/lib/api-client';
import type { CollectionDetailResponse } from '@/lib/api-client';
import { COLLECTIONS_PREFIX, queries } from '@/lib/api-queries';
import { useApi } from '@/lib/use-api';
import type { CadenceFilter } from '@/components/analytics/use-analytics';

/*
 * Collection keys live under `analytics:` so every existing check-in, note or
 * goal mutation that refreshes analytics also refreshes streaks and sprints.
 */

export function useCollections(dateKey: string, range: AnalyticsRange = '30d') {
  const query = useApi(...queries.collections(dateKey, range));
  return { ...query, collections: query.data?.collections ?? [] };
}

export function useCollectionDetail(id: string, range: AnalyticsRange, cadence: CadenceFilter, dateKey: string) {
  return useApi<CollectionDetailResponse>(
    `${COLLECTIONS_PREFIX}:detail:${id}:${range}:${cadence}:${dateKey}`,
    () => api.collections.get(id, { range, cadence, dateKey }),
  );
}
