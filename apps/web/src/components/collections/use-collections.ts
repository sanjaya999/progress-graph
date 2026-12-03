'use client';

import type { AnalyticsRange } from '@progress-graph/core';
import { api } from '@/lib/api-client';
import type { CollectionDetailResponse, CollectionWithSummary } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';
import type { CadenceFilter } from '@/components/analytics/use-analytics';

/*
 * Collection keys live under `analytics:` so every existing check-in, note or
 * goal mutation that refreshes analytics also refreshes streaks and sprints.
 */

export const COLLECTIONS_PREFIX = 'analytics:collections';

export function useCollections(dateKey: string, range: AnalyticsRange = '30d') {
  const query = useApi<{ collections: CollectionWithSummary[] }>(
    `${COLLECTIONS_PREFIX}:list:${range}:${dateKey}`,
    () => api.collections.list({ range, dateKey }),
  );
  return { ...query, collections: query.data?.collections ?? [] };
}

export function useCollectionDetail(id: string, range: AnalyticsRange, cadence: CadenceFilter, dateKey: string) {
  return useApi<CollectionDetailResponse>(
    `${COLLECTIONS_PREFIX}:detail:${id}:${range}:${cadence}:${dateKey}`,
    () => api.collections.get(id, { range, cadence, dateKey }),
  );
}
