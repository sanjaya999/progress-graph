import assert from 'node:assert/strict';
import { test } from 'node:test';

import { generateUuid } from '../uuid.ts';

// What the server's z.uuid() accepts for version 4.
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function assertValidAndUnique(count: number) {
  const ids = Array.from({ length: count }, generateUuid);
  for (const id of ids) assert.match(id, V4);
  assert.equal(new Set(ids).size, count);
}

test('generates unique RFC 4122 v4 UUIDs with Web Crypto', () => {
  assert.ok(globalThis.crypto?.getRandomValues);
  assertValidAndUnique(5_000);
});

test('generates unique RFC 4122 v4 UUIDs where Web Crypto is missing, as on Hermes', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try {
    assert.equal(globalThis.crypto, undefined);
    assertValidAndUnique(5_000);
  } finally {
    Object.defineProperty(globalThis, 'crypto', original!);
  }
});
