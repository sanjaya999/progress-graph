/** Done / Semi / Miss taps, shared by Overview and collection screens. Work offline. */
import { getPeriodKeyForCadence } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { useCallback, useRef } from 'react';

import { errorMessage } from '../lib/api';
import type { ServerCheckIn } from '../lib/api';
import { keepManualClear } from '../lib/goalLinks';
import { haptics, toast } from '../lib/haptics';
import { outbox } from '../lib/sync';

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

/**
 * Applies a tap at once and queues it for the server. Delivery refreshes every
 * mounted screen and the widgets, so callers only render.
 */
export function useCheckInWriter(options: {
  today: string;
  rows: readonly ServerCheckIn[];
  apply: (goalId: string, periodKey: string, next: ServerCheckIn | undefined) => void;
}) {
  const latest = useRef(options);
  latest.current = options;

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
    outbox
      .enqueue(
        next
          ? { kind: 'checkin.upsert', goalId: goal.id, periodKey, status: next, note: current?.note ?? undefined }
          : { kind: 'checkin.delete', goalId: goal.id, periodKey },
      )
      .then(() => {
        if (!next) void keepManualClear(goal.id, periodKey).catch((error) => toast(errorMessage(error), { alert: true }));
      })
      .catch((error) => {
        // Not stored, so the screen must not show it as saved.
        apply(goal.id, periodKey, current);
        haptics.error();
        toast(errorMessage(error), { alert: true });
      });
  }, []);
}
