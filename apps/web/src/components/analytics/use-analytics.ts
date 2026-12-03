'use client';

import type { AnalyticsRange, Cadence } from '@progress-graph/core';
import { queries } from '@/lib/api-queries';
import { useApi } from '@/lib/use-api';

export type CadenceFilter = 'all' | Cadence;

export const RANGE_OPTIONS: Array<{ value: AnalyticsRange; label: string }> = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
];

export const CADENCE_OPTIONS: Array<{ value: CadenceFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

/** Overall analytics, or one collection's isolated view when `collectionId` is set. */
export function useAnalytics(range: AnalyticsRange, cadence: CadenceFilter, dateKey: string, collectionId?: string | null) {
  return useApi(...queries.analytics(dateKey, range, cadence, collectionId), { keepPrevious: true });
}
