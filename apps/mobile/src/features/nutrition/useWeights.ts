/** Weigh-ins with their seven-day average: the last 90 days up to the latest one, and all of them once asked for. */
import type { WeightPoint } from '@progress-graph/core';

import { api } from '../../lib/api';
import { useResource } from '../../lib/hooks';
import type { Resource } from '../../lib/hooks';
import { useWhen } from './useTrend';

const load = (range: '90d' | 'all') => api.weight.history(range).then(({ series }) => series);

export const useWeights = (): Resource<WeightPoint[]> => useResource('weight:90d', () => load('90d'));

export const useAllWeights = (wanted: boolean) => useWhen(wanted ? 'weight:all' : null, () => load('all'));
