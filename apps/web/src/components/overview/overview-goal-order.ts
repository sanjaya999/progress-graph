import type { CheckInStatus } from '@progress-graph/core';
import type { GoalRecord } from '@/lib/api-client';

const CADENCE_ORDER = { daily: 0, weekly: 1, monthly: 2 };

export function planOverviewGoals(
  goals: ReadonlyArray<Pick<GoalRecord, 'id' | 'cadence' | 'weight'>>,
  statusOf: (id: string) => CheckInStatus,
) {
  const foldable = goals.length >= 8;
  const sorted = [...goals].sort((a, b) => (
    (foldable ? Number(statusOf(b.id) === 'pending') - Number(statusOf(a.id) === 'pending') : 0)
    || CADENCE_ORDER[a.cadence] - CADENCE_ORDER[b.cadence]
    || b.weight - a.weight
  ));
  return { foldable, ids: sorted.map((goal) => goal.id) };
}
