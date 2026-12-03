'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { api, errorMessage } from '@/lib/api-client';
import type { CheckInRecord, GoalRecord } from '@/lib/api-client';
import { currentPeriodKey } from '@/lib/format';
import { invalidate, useApi } from '@/lib/use-api';

type GoalsPayload = { goals: GoalRecord[]; checkIns?: CheckInRecord[] };

/**
 * Cache key: `goals:<date>:<scope>:<archive>` where scope is `all` (every goal)
 * or `c-<collectionId>` (one collection's goals).
 */
function goalsKey(dateKey: string, scope: string, includeArchived: boolean) {
  return `goals:${dateKey}:${scope}:${includeArchived ? 'all' : 'active'}`;
}

/** Goals with their current-period check-in status for the given local date. */
export function useGoals(dateKey: string, includeArchived = false, collectionId?: string | null) {
  const scope = collectionId ? `c-${collectionId}` : 'all';
  const key = goalsKey(dateKey, scope, includeArchived);
  const query = useApi<GoalsPayload>(key, () => api.goals.list({
    dateKey, includeArchived, ...(collectionId ? { collectionId } : {}),
  }));
  const toast = useToast();
  const { mutate } = query;

  const statusById = useMemo(() => {
    const map = new Map<string, RecordedCheckInStatus>();
    for (const checkIn of query.data?.checkIns ?? []) map.set(checkIn.goalId, checkIn.status);
    return map;
  }, [query.data]);

  const statusOf = useCallback((goalId: string): CheckInStatus => statusById.get(goalId) ?? 'pending', [statusById]);

  // Read through a ref, so `setStatus` keeps its identity across check-ins.
  const statusRef = useRef(statusById);
  useEffect(() => {
    statusRef.current = statusById;
  });
  /** The last request per goal period; the next one waits for it, so rapid clicks land in order. */
  const writes = useRef(new Map<string, Promise<unknown>>());

  /** Optimistic 3-state check-in. Passing the current status clears it back to pending. */
  const setStatus = useCallback(async (goal: GoalRecord, next: RecordedCheckInStatus) => {
    const periodKey = currentPeriodKey(dateKey, goal.cadence);
    const current = statusRef.current.get(goal.id);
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

    const slot = `${goal.id}:${periodKey}`;
    const write = (writes.current.get(slot) ?? Promise.resolve())
      .catch(() => undefined)
      .then((): Promise<unknown> =>
        clearing ? api.checkins.clear(goal.id, periodKey) : api.checkins.upsert({ goalId: goal.id, periodKey, status: next }),
      );
    writes.current.set(slot, write);
    try {
      await write;
      // Refresh graphs, streaks and every sibling goals list; keep this list's optimistic state.
      void invalidate(
        'analytics',
        goalsKey(dateKey, scope, !includeArchived),
        scope === 'all' ? `goals:${dateKey}:c-` : `goals:${dateKey}:all:`,
      );
    } catch (error) {
      rollback();
      toast(errorMessage(error, 'Could not save check-in'), { tone: 'error' });
    }
  }, [dateKey, includeArchived, mutate, scope, toast]);

  return { ...query, goals: query.data?.goals ?? [], statusOf, setStatus };
}
