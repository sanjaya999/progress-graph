import assert from 'node:assert/strict';
import { test } from 'node:test';

import { missingPoints, missingWhile, movesSince, settleMoves } from '../indexMoves.ts';

const waiting = (points: number) => ({ points, settledAt: null });

test('an answer counts until a chart from after its delivery is here', () => {
  assert.equal(missingPoints([waiting(8)], 1_000), 8);
  const settled = settleMoves([waiting(8)], 2_000);
  assert.equal(missingPoints(settled, 1_000), 8, 'the old chart still lacks it');
  assert.equal(missingPoints(settled, 2_000), 0);
});

test('a cached chart of another range lacks every answer given since', () => {
  const moves = [...settleMoves([waiting(8)], 2_000), waiting(-5)];
  assert.equal(missingPoints(moves, 2_500), -5);
  assert.equal(missingPoints(moves, 1_000), 3);
  assert.equal(missingPoints(moves, null), 3);
});

test('a cleared answer, or one taken back after a failed save, adds nothing', () => {
  assert.equal(missingPoints([waiting(8), waiting(-8)], 1_000), 0);
});

test('settling keeps the time of answers that already had one', () => {
  const first = settleMoves([waiting(8)], 2_000);
  assert.deepEqual(settleMoves([...first, waiting(5)], 3_000).map(({ settledAt }) => settledAt), [2_000, 3_000]);
  assert.equal(settleMoves(first, 4_000), first, 'nothing waited');
});

test('a new day keeps what still waits and drops what the server had before it', () => {
  const moves = [{ points: 8, settledAt: 1_000 }, { points: 5, settledAt: 5_000 }, waiting(2)];
  assert.deepEqual(movesSince(moves, 4_000).map(({ points }) => points), [5, 2]);
});

test('another page counts waiting answers only while something waits', () => {
  const moves = [...settleMoves([waiting(8)], 2_000), waiting(5)];
  assert.equal(missingWhile(true, moves, 1_000), 13);
  assert.equal(missingWhile(true, moves, 3_000), 5);
  assert.equal(missingWhile(false, moves, 3_000), 0, 'all sent, though the list does not say so yet');
  assert.equal(missingWhile(false, moves, 1_000), 8, 'a cached chart from before');
});
