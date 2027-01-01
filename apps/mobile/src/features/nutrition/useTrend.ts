/** Calories and weight of many days, from the analytics the server already answers. */
import { addDays } from '@progress-graph/core';
import type { AnalyticsRange, WeightPoint } from '@progress-graph/core';

import { api } from '../../lib/api';
import type { NutritionTrendPoint } from '../../lib/api';
import { useResource } from '../../lib/hooks';
import type { Resource } from '../../lib/hooks';
import { mondayOf } from '../../lib/nutritionView';

export interface Trend {
  /** Every day of the range, 0 for a day without food; only days with food for all time. */
  nutritionTrend: NutritionTrendPoint[];
  weightSeries: WeightPoint[];
}

// The rest of the answer is for other pages and would only fill the device's cache.
const load = async (range: AnalyticsRange, dateKey: string): Promise<Trend> => {
  const { nutritionTrend, weightSeries } = await api.analytics({ range, dateKey });
  return { nutritionTrend, weightSeries };
};

/** The last 90 days: the week on the cover, the graphs and what you burn. The key makes food, water and weight reload it. */
export function useTrend(today: string): Resource<Trend> {
  return useResource(`analytics:nutrition:${today}`, () => load('90d', today));
}

/** Loaded only while `key` is not null. */
export function useWhen<T>(key: string | null, ask: () => Promise<T>): Resource<T | null> {
  return useResource<T | null>(key ?? 'nothing', () => (key ? ask() : Promise.resolve(null)));
}

/** Everything ever logged, once it is asked for. */
export const useAllTime = (wanted: boolean, today: string) => useWhen(wanted ? `analytics:nutrition-all:${today}` : null, () => load('all', today));

/** Calories by day for the week of `dateKey`: from the trend, or asked for when that week is older. */
export function useWeekCalories(dateKey: string, today: string, trend: readonly NutritionTrendPoint[] | undefined): (dateKey: string) => number | undefined {
  const monday = mondayOf(dateKey);
  const begins = trend?.[0]?.dateKey ?? addDays(today, -89);
  const older = useWhen(monday < begins ? `analytics:week:${monday}` : null, () => load('7d', addDays(monday, 6)));
  const days = [...(older.data?.nutritionTrend ?? []), ...(trend ?? [])];
  return (key) => days.find((day) => day.dateKey === key)?.calories;
}
