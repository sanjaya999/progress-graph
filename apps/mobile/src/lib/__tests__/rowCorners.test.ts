import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rowCorners } from '../rowCorners.ts';

const ends = (index: number, count: number) => {
  const { borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius } = rowCorners(index, count);
  assert.equal(borderTopLeftRadius, borderTopRightRadius);
  assert.equal(borderBottomLeftRadius, borderBottomRightRadius);
  return [borderTopLeftRadius, borderBottomLeftRadius];
};

test('only the ends of a group are wide', () => {
  assert.deepEqual([0, 1, 2].map((index) => ends(index, 3)), [[24, 6], [6, 6], [6, 24]]);
  assert.deepEqual(ends(0, 1), [24, 24]);
});
