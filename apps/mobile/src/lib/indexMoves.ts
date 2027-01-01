/**
 * What answers add to the index while the chart's own numbers do not hold them yet. Charts of other
 * ranges come from the cache, from before the answer, so each answer is held against the moment its
 * chart was confirmed. Free of React Native, so it runs under `node --test`.
 */
import type { RecordedCheckInStatus } from '@progress-graph/core';

import type { OutboxOp } from './outbox';

export interface IndexMove {
  goalId: string;
  periodKey: string;
  /** The answer it left; undefined once cleared. */
  status: RecordedCheckInStatus | undefined;
  points: number;
  /** When the server had it; null while it waits. */
  settledAt: number | null;
}

/** Marks the answers the server now has. An older answer on its way settles nothing while a newer one waits. */
export function settleMoves(moves: readonly IndexMove[], ops: readonly OutboxOp[], now: number): readonly IndexMove[] {
  const settled = ops.filter((op) => {
    if (op.kind !== 'checkin.upsert' && op.kind !== 'checkin.delete') return false;
    const last = moves.filter((move) => move.goalId === op.goalId && move.periodKey === op.periodKey).at(-1);
    return last !== undefined && last.status === (op.kind === 'checkin.upsert' ? op.status : undefined);
  }) as Array<Extract<OutboxOp, { kind: 'checkin.upsert' | 'checkin.delete' }>>;
  if (!settled.length) return moves;
  return moves.map((move) =>
    move.settledAt === null && settled.some((op) => op.goalId === move.goalId && op.periodKey === move.periodKey)
      ? { ...move, settledAt: now }
      : move,
  );
}

/** Points a chart confirmed at `syncedAt` does not hold. */
export function missingPoints(moves: readonly IndexMove[], syncedAt: number | null): number {
  return moves.reduce(
    (sum, move) => (move.settledAt === null || move.settledAt > (syncedAt ?? 0) ? sum + move.points : sum),
    0,
  );
}
