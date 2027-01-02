import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { OutboxEntry } from '../outbox.ts';
import { syncNotice } from '../syncNotice.ts';

const status = (overrides: Partial<Parameters<typeof syncNotice>[0]> = {}) => ({
  offline: false,
  syncing: false,
  pending: 0,
  blocked: [] as readonly OutboxEntry[],
  ...overrides,
});

const blockedEntry: OutboxEntry = {
  seq: 1,
  op: { kind: 'water.add', id: 'w', dateKey: '2026-12-03', amountMl: 250 },
  queuedAt: 0,
  blocked: { status: 422, message: 'Invalid' },
};

describe('sync notice', () => {
  test('nothing shows while online and fully synced', () => {
    assert.equal(syncNotice(status()), null);
  });

  test('a normal online send is quiet, so a tap does not move the screen', () => {
    for (const notice of [syncNotice(status({ pending: 1 })), syncNotice(status({ pending: 1, syncing: true }))]) {
      assert.equal(notice?.urgent, false);
    }
  });

  test('offline shows at once, with or without pending changes', () => {
    assert.deepEqual(syncNotice(status({ offline: true, pending: 2 })), {
      label: 'Offline · 2 pending sync',
      short: 'Offline, 2 waiting',
      actions: [],
      urgent: true,
    });
    assert.equal(syncNotice(status({ offline: true }))?.label, 'Offline · Showing saved data');
  });

  test('refused changes show at once with Retry and Discard, even offline', () => {
    assert.deepEqual(syncNotice(status({ offline: true, blocked: [blockedEntry] })), {
      label: '1 change couldn’t sync',
      short: '1 couldn’t sync',
      actions: ['retry', 'discard'],
      urgent: true,
    });
  });

  test('a stalled online queue offers Retry', () => {
    assert.deepEqual(syncNotice(status({ pending: 3 }))?.actions, ['retry']);
    assert.equal(syncNotice(status({ pending: 3, syncing: true }))?.label, 'Syncing 3 changes…');
  });
});
