/** Done / Semi / Miss taps, shared by Today and collection screens. Work offline. */
import { goalPeriodKey } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { useCallback, useRef } from 'react';

import { errorMessage } from '../lib/api';
import type { ServerCheckIn } from '../lib/api';
import { keepManualClear } from '../lib/goalLinks';
import { haptics, toast } from '../lib/haptics';
import { outbox, readCache } from '../lib/sync';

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

/** Status of each goal's period that contains `today`, and of a one-day goal's day. */
export function currentStatuses(
  goals: readonly Goal[],
  rows: readonly ServerCheckIn[],
  today: string,
): Map<string, RecordedCheckInStatus> {
  const periods = new Map(goals.map((goal) => [goal.id, goalPeriodKey(goal, today)]));
  return new Map(
    rows.filter((row) => periods.get(row.goalId) === row.periodKey).map((row) => [row.goalId, row.status]),
  );
}

/**
 * Puts an answer in what the other pages last saw, so that Today, Plans and a collection agree while
 * it waits to be sent. They read it when they come to the front.
 */
function shareCheckIn(goal: Goal, today: string, periodKey: string, next: ServerCheckIn | undefined): void {
  for (const key of [`goals:${today}`, 'plans', ...(goal.collectionId ? [`collection:${goal.collectionId}:${today}`] : [])]) {
    void readCache.update<{ checkIns?: ServerCheckIn[] }>(key, (data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goal.id, periodKey, next) }));
  }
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
    const periodKey = goalPeriodKey(goal, today);
    const current = rows.find((row) => row.goalId === goal.id && row.periodKey === periodKey);
    const next = current?.status === tapped ? undefined : tapped;
    const show = (row: ServerCheckIn | undefined) => {
      shareCheckIn(goal, today, periodKey, row);
      apply(goal.id, periodKey, row);
    };
    haptics.tap();
    show(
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
        show(current);
        haptics.error();
        toast(errorMessage(error), { alert: true });
      });
  }, []);
}
