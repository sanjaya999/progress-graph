'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import { useCallback, useMemo } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { api, errorMessage } from '@/lib/api-client';
import type { CheckInRecord, GoalRecord } from '@/lib/api-client';
import { currentPeriodKey } from '@/lib/format';
import { invalidate, useApi } from '@/lib/use-api';

type GoalsPayload = { goals: GoalRecord[]; checkIns?: CheckInRecord[] };

/** Goals with their current-period check-in status for the given local date. */
export function useGoals(dateKey: string, includeArchived = false) {
  const key = `goals:${dateKey}:${includeArchived ? 'all' : 'active'}`;
  const query = useApi<GoalsPayload>(key, () => api.goals.list({ dateKey, includeArchived }));
  const toast = useToast();
  const { mutate } = query;

  const statusById = useMemo(() => {
    const map = new Map<string, RecordedCheckInStatus>();
    for (const checkIn of query.data?.checkIns ?? []) map.set(checkIn.goalId, checkIn.status);
    return map;
  }, [query.data]);

  const statusOf = useCallback((goalId: string): CheckInStatus => statusById.get(goalId) ?? 'pending', [statusById]);

  /** Optimistic 3-state check-in. Passing the current status clears it back to pending. */
  const setStatus = useCallback(async (goal: GoalRecord, next: RecordedCheckInStatus) => {
    const periodKey = currentPeriodKey(dateKey, goal.cadence);
    const current = statusById.get(goal.id);
    const clearing = current === next;

    const rollback = mutate((data) => {
      if (!data) return data;
      const others = (data.checkIns ?? []).filter((checkIn) => checkIn.goalId !== goal.id);
      if (clearing) return { ...data, checkIns: others };
      const now = new Date().toISOString();
      return {
        ...data,
        checkIns: [...others, {
          id: `optimistic-${goal.id}`, goalId: goal.id, periodKey, status: next, note: null, createdAt: now, updatedAt: now,
        }],
      };
    });

    try {
      if (clearing) await api.checkins.clear(goal.id, periodKey);
      else await api.checkins.upsert({ goalId: goal.id, periodKey, status: next });
      // Refresh the graph and the sibling goals list; keep this list's optimistic state.
      void invalidate('analytics', `goals:${dateKey}:${includeArchived ? 'active' : 'all'}`);
    } catch (error) {
      rollback();
      toast(errorMessage(error, 'Could not save check-in'), { tone: 'error' });
    }
  }, [dateKey, includeArchived, mutate, statusById, toast]);

  return { ...query, goals: query.data?.goals ?? [], statusOf, setStatus };
}
