import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answerRoom } from '../answerRoom.ts';

/** The phone's width less the page's edges and the card's. */
const row = (phone: number) => phone - 32 - 20;

test('word, icon and points fit their button on every phone, with any text size', () => {
  for (const phone of [320, 360, 390, 411, 600]) {
    for (const letters of [2, 3]) {
      const { padding, scale, growth } = answerRoom(row(phone), 4, letters);
      const button = (row(phone) - 8) / 3;
      assert.ok((68 + 9 * letters) * scale * growth <= button - 4 - 2 * padding + 1e-9, `${phone} wide, ${letters} letters`);
      assert.ok(15 * scale >= 11, `still readable: ${15 * scale}`);
    }
  }
});

test('the approved picture keeps its sizes', () => {
  const { padding, scale } = answerRoom(row(390), 4, 2);
  assert.equal(padding, 10);
  assert.ok(scale > 0.98);
});
