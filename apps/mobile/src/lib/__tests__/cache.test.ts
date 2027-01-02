import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cacheScope, createReadCache } from '../cache.ts';
import type { KeyValueStore } from '../cache.ts';

function memoryStore() {
  const map = new Map<string, string>();
  const store: KeyValueStore & { map: Map<string, string>; failRemoves: boolean } = {
    map,
    failRemoves: false,
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => void map.set(key, value),
    multiRemove: async (keys) => {
      if (store.failRemoves) throw new Error('remove failed');
      keys.forEach((key) => map.delete(key));
    },
  };
  return store;
}

const ALICE = cacheScope('alice', 'https://progress-graph.vercel.app');
const BOB = cacheScope('bob', 'https://progress-graph.vercel.app');
const ALICE_SELF_HOSTED = cacheScope('alice', 'https://self-hosted.example');

test('returns what was stored for the same account, with its sync time', async () => {
  const cache = createReadCache(memoryStore());
  await cache.setScope(ALICE);
  await cache.set('goals:2026-12-03', { data: { goals: [1, 2] }, syncedAt: 1_000 });
  assert.deepEqual(await cache.get('goals:2026-12-03'), { data: { goals: [1, 2] }, syncedAt: 1_000 });
  assert.equal(await cache.get('goals:2026-12-02'), null);
});

test('survives a restart', async () => {
  const store = memoryStore();
  const first = createReadCache(store);
  await first.setScope(ALICE);
  await first.set('plans', { data: 'p', syncedAt: 5 });
  const second = createReadCache(store);
  await second.setScope(ALICE);
  assert.deepEqual(await second.get('plans'), { data: 'p', syncedAt: 5 });
});

test('switching account or server deletes the previous data', async () => {
  for (const next of [BOB, ALICE_SELF_HOSTED, null]) {
    const store = memoryStore();
    const cache = createReadCache(store);
    await cache.setScope(ALICE);
    await cache.set('plans', { data: 'secret', syncedAt: 1 });
    await cache.setScope(next);
    assert.equal(await cache.get('plans'), null);
    assert.equal(
      [...store.map.values()].some((value) => value.includes('secret')),
      false,
      `nothing of alice's is left after switching to ${next}`,
    );
  }
});

test('another account never reads leftovers, even when deleting them failed', async () => {
  const store = memoryStore();
  const cache = createReadCache(store);
  await cache.setScope(ALICE);
  await cache.set('plans', { data: 'secret', syncedAt: 1 });
  store.failRemoves = true;
  await cache.setScope(BOB);
  await cache.set('other', { data: 'x', syncedAt: 1 });
  // A stale index that still lists alice's key must not leak it either.
  const index = JSON.parse(store.map.get('pg.readCache.index')!);
  index.records.push({ key: 'plans', bytes: 10 });
  store.map.set('pg.readCache.index', JSON.stringify(index));
  const reopened = createReadCache(store);
  await reopened.setScope(BOB);
  assert.equal(await reopened.get('plans'), null);
});

test('without a signed-in account nothing is read or written', async () => {
  const store = memoryStore();
  const cache = createReadCache(store);
  await cache.set('plans', { data: 'x', syncedAt: 1 });
  assert.equal(await cache.get('plans'), null);
  assert.equal(store.map.size, 0);
});

test('keeps at most maxEntries, evicting the least recently used', async () => {
  const cache = createReadCache(memoryStore(), { maxEntries: 3, maxBytes: 1_000_000 });
  await cache.setScope(ALICE);
  for (const key of ['a', 'b', 'c']) await cache.set(key, { data: key, syncedAt: 1 });
  await cache.get('a');
  await cache.set('d', { data: 'd', syncedAt: 1 });
  assert.equal(await cache.get('b'), null);
  for (const key of ['a', 'c', 'd']) assert.equal((await cache.get(key))?.data, key);
});

test('keeps the total size under maxBytes and skips entries larger than the budget', async () => {
  const store = memoryStore();
  const cache = createReadCache(store, { maxEntries: 40, maxBytes: 300 });
  await cache.setScope(ALICE);
  await cache.set('first', { data: 'x'.repeat(150), syncedAt: 1 });
  await cache.set('second', { data: 'y'.repeat(150), syncedAt: 1 });
  assert.equal(await cache.get('first'), null, 'oldest evicted to fit');
  assert.equal((await cache.get('second'))?.data, 'y'.repeat(150));

  await cache.set('huge', { data: 'z'.repeat(1_000), syncedAt: 1 });
  assert.equal(await cache.get('huge'), null);
  const stored = [...store.map.entries()].filter(([key]) => key.startsWith('pg.readCache:'));
  assert.ok(stored.reduce((sum, [, value]) => sum + value.length, 0) <= 300);
});

test('concurrent writes all land in the index', async () => {
  const cache = createReadCache(memoryStore());
  await cache.setScope(ALICE);
  const keys = Array.from({ length: 20 }, (_, i) => `k${i}`);
  await Promise.all(keys.map((key) => cache.set(key, { data: key, syncedAt: 1 })));
  for (const key of keys) assert.equal((await cache.get(key))?.data, key);
});

test('peek returns what this session read or wrote, in the same frame', async () => {
  const store = memoryStore();
  const first = createReadCache(store);
  await first.setScope(ALICE);
  await first.set('plans', { data: 'p', syncedAt: 5 });
  assert.deepEqual(first.peek('plans'), { data: 'p', syncedAt: 5 });

  // After a restart nothing is in memory until it is read once.
  const second = createReadCache(store);
  await second.setScope(ALICE);
  assert.equal(second.peek('plans'), null);
  await second.get('plans');
  assert.deepEqual(second.peek('plans'), { data: 'p', syncedAt: 5 });
});

test('peek never returns another account\'s data or an evicted entry', async () => {
  const cache = createReadCache(memoryStore(), { maxEntries: 1, maxBytes: 1_000_000 });
  await cache.setScope(ALICE);
  await cache.set('a', { data: 1, syncedAt: 1 });
  await cache.set('b', { data: 2, syncedAt: 2 });
  assert.equal(cache.peek('a'), null, 'evicted');
  await cache.setScope(BOB);
  assert.equal(cache.peek('b'), null);
});

test('changes to one entry follow each other, and never make an entry', async () => {
  const cache = createReadCache(memoryStore());
  await cache.setScope(ALICE);
  await cache.set('plans', { data: [1], syncedAt: 7 });
  // Not awaited one by one, as two quick answers are not.
  await Promise.all([2, 3, 4].map((next) => cache.update<number[]>('plans', (all) => [...all, next])));
  assert.deepEqual(await cache.get('plans'), { data: [1, 2, 3, 4], syncedAt: 7 });
  assert.deepEqual(cache.peek('plans'), { data: [1, 2, 3, 4], syncedAt: 7 });
  await cache.update<number[]>('goals:2026-12-03', () => [1]);
  assert.equal(await cache.get('goals:2026-12-03'), null);
});
