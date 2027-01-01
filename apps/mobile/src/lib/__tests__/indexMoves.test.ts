import assert from 'node:assert/strict';
import { test } from 'node:test';

import { missingPoints, settleMoves } from '../indexMoves.ts';
import type { IndexMove } from '../indexMoves.ts';
import type { OutboxOp } from '../outbox.ts';

const DAY = '2026-12-27';
const move = (goalId: string, status: IndexMove['status'], points: number): IndexMove => ({
  goalId,
  periodKey: DAY,
  status,
  points,
  settledAt: null,
});
const done = (goalId: string): OutboxOp => ({ kind: 'checkin.upsert', goalId, periodKey: DAY, status: 'done' });
const cleared = (goalId: string): OutboxOp => ({ kind: 'checkin.delete', goalId, periodKey: DAY });

test('an answer counts until a chart from after its delivery is here', () => {
  const waiting = [move('phone', 'done', 8)];
  assert.equal(missingPoints(waiting, 1_000), 8);
  const settled = settleMoves(waiting, [done('phone')], 2_000);
  assert.equal(missingPoints(settled, 1_000), 8, 'the old chart still lacks it');
  assert.equal(missingPoints(settled, 2_500), 0);
});

test('a cached chart of another range lacks an answer given since', () => {
  const settled = settleMoves([move('phone', 'done', 8)], [done('phone')], 2_000);
  const moves = [...settled, move('cards', 'not_done', -5)];
  assert.equal(missingPoints(moves, 2_500), -5);
  assert.equal(missingPoints(moves, 1_000), 3);
  assert.equal(missingPoints(moves, null), 3);
});

test('a changed answer settles with the last one only', () => {
  const moves = [move('phone', 'done', 8), move('phone', 'not_done', -16)];
  assert.equal(settleMoves(moves, [done('phone')], 2_000), moves, 'Miss still waits');
  const both = settleMoves(moves, [{ kind: 'checkin.upsert', goalId: 'phone', periodKey: DAY, status: 'not_done' }], 3_000);
  assert.deepEqual(both.map(({ settledAt }) => settledAt), [3_000, 3_000]);
});

test('a cleared answer and an answer taken back after a failed save add nothing', () => {
  const moves = [move('phone', 'done', 8), move('phone', undefined, -8)];
  assert.equal(missingPoints(moves, null), 0);
  assert.equal(missingPoints(settleMoves(moves, [cleared('phone')], 2_000), 1_000), 0);
});

test('other goals, other days and water settle nothing', () => {
  const moves = [move('phone', 'done', 8)];
  const ops: OutboxOp[] = [done('run'), { ...done('phone'), periodKey: '2026-12-26' } as OutboxOp, { kind: 'water.add', id: 'w', dateKey: DAY, amountMl: 250 }];
  assert.equal(settleMoves(moves, ops, 2_000), moves);
});
