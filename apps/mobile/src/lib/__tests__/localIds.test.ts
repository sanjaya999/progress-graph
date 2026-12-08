import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { deterministicUuid } from '../local/ids.ts';

// The server's z.uuid(): versions 1 to 8 with the RFC 9562 variant.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('deterministicUuid', () => {
  test('gives the same valid UUID for the same seed', () => {
    const id = deterministicUuid('copy-yesterday:log-1:2026-12-08');
    assert.match(id, UUID);
    assert.equal(deterministicUuid('copy-yesterday:log-1:2026-12-08'), id);
  });

  test('gives different ids for different seeds', () => {
    const ids = new Set(Array.from({ length: 2_000 }, (_, index) => deterministicUuid(`copy-yesterday:log-${index}:2026-12-08`)));
    assert.equal(ids.size, 2_000);
    for (const id of ids) assert.match(id, UUID);
  });
});
