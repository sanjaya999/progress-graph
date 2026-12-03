/** Optimistic Done / Semi / Miss taps, shared by Overview and collection screens. */
import { getPeriodKeyForCadence } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { useCallback, useRef } from 'react';

import { api, errorMessage } from '../lib/api';
import type { ServerCheckIn } from '../lib/api';
import { haptics, toast } from '../lib/haptics';
import { scheduleWidgetRefresh } from '../widgets/refreshWidgets';

/** `rows` with the check-in for one goal and period replaced, or removed. */
export function withCheckIn(
  rows: ServerCheckIn[],
  goalId: string,
  periodKey: string,
  next: ServerCheckIn | undefined,
): ServerCheckIn[] {
  const others = rows.filter((row) => row.goalId !== goalId || row.periodKey !== periodKey);
  return next ? [...others, next] : others;
}

/** Status of each goal's period that contains `today`. */
export function currentStatuses(
  goals: readonly Goal[],
  rows: readonly ServerCheckIn[],
  today: string,
): Map<string, RecordedCheckInStatus> {
  const periods = new Map(goals.map((goal) => [goal.id, getPeriodKeyForCadence(today, goal.cadence)]));
  return new Map(
    rows.filter((row) => periods.get(row.goalId) === row.periodKey).map((row) => [row.goalId, row.status]),
  );
}

export function useCheckInWriter(options: {
  today: string;
  rows: readonly ServerCheckIn[];
  apply: (goalId: string, periodKey: string, next: ServerCheckIn | undefined) => void;
  /** Runs once after a burst of taps has been written. */
  settled: () => Promise<void>;
}) {
  const latest = useRef(options);
  latest.current = options;
  // Writes for one goal run in order, so quick re-taps can't land out of order.
  const queues = useRef(new Map<string, Promise<void>>());
  const pending = useRef(0);

  return useCallback((goal: Goal, tapped: RecordedCheckInStatus) => {
    const { today, rows, apply } = latest.current;
    const periodKey = getPeriodKeyForCadence(today, goal.cadence);
    const current = rows.find((row) => row.goalId === goal.id && row.periodKey === periodKey);
    const next = current?.status === tapped ? undefined : tapped;
    haptics.tap();
    apply(
      goal.id,
      periodKey,
      next
        ? { ...current, id: current?.id ?? `pending-${goal.id}`, goalId: goal.id, periodKey, status: next }
        : undefined,
    );

    pending.current++;
    const write = async () => {
      try {
        if (next) {
          await api.checkIns.upsert({
            goalId: goal.id,
            periodKey,
            status: next,
            // The endpoint clears the note when it's omitted.
            note: current?.note ?? undefined,
          });
        } else {
          await api.checkIns.remove(goal.id, periodKey);
        }
      } catch (error) {
        haptics.error();
        toast(errorMessage(error), { alert: true });
      } finally {
        pending.current--;
        if (pending.current === 0) {
          await latest.current.settled();
          scheduleWidgetRefresh();
        }
      }
    };
    const queued = (queues.current.get(goal.id) ?? Promise.resolve()).then(write);
    queues.current.set(goal.id, queued);
  }, []);
}
