import './socialImports.ts';

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import type { StepBoard } from '@progress-graph/core';

const { createStepBoard, SEND_EVERY_MS, SEND_RETRY_MS } = await import('../stepBoard/core.ts');

const EMPTY: StepBoard = { joined: false, thisWeek: [], lastWeek: [] };
const START = Date.UTC(2026, 11, 30, 12);

/** One phone and a server that keeps the highest total of a day, like the real one. */
function world() {
  const phone = { now: START, today: '2026-12-30', counted: {} as Record<string, number> | null };
  const server = { joined: false, days: {} as Record<string, number>, sends: [] as Array<Record<string, number>>, error: null as number | null };
  const kept = new Map<string, { joined: boolean; sentAt: number }>();
  const reach = () => {
    if (server.error !== null) throw Object.assign(new Error('no'), { status: server.error });
  };
  const open = () => createStepBoard({
    now: () => phone.now,
    today: () => phone.today,
    load: async (account) => kept.get(account) ?? null,
    save: async (account, value) => { kept.set(account, value); },
    countedSteps: async () => phone.counted,
    server: {
      read: async () => { reach(); return { ...EMPTY, joined: server.joined }; },
      join: async () => { reach(); server.joined = true; },
      leave: async () => { reach(); server.joined = false; server.days = {}; },
      send: async (days) => {
        reach();
        server.sends.push(days);
        if (server.joined) for (const [day, steps] of Object.entries(days)) server.days[day] = Math.max(server.days[day] ?? 0, steps);
        return { joined: server.joined };
      },
    },
  });
  return { phone, server, kept, open };
}

let w: ReturnType<typeof world>;
let board: ReturnType<ReturnType<typeof world>['open']>;
beforeEach(() => {
  w = world();
  board = w.open();
  board.attach('me');
});

describe('sending', () => {
  test('never happens before joining', async () => {
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.send();
    await board.send(true);
    await board.refresh();
    await board.send(true);
    assert.deepEqual(w.server.sends, []);
  });

  test('starts with joining, then at most every 15 minutes, also after the app was closed', async () => {
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.join();
    assert.deepEqual(w.server.days, { '2026-12-30': 4_000 });
    w.phone.counted = { '2026-12-30': 4_500 };
    await board.send();
    const reopened = w.open();
    reopened.attach('me');
    await reopened.send();
    assert.equal(w.server.sends.length, 1);
    w.phone.now += SEND_EVERY_MS;
    await reopened.send();
    assert.deepEqual(w.server.days, { '2026-12-30': 4_500 });
  });

  test('catches up on every day after being offline', async () => {
    await board.join();
    w.server.error = 0;
    w.phone.now += SEND_EVERY_MS;
    w.phone.counted = { '2026-12-30': 6_000 };
    await board.send();
    w.server.error = null;
    await board.send();
    assert.deepEqual(w.server.days, {});
    w.phone.now += 2 * 86_400_000;
    w.phone.today = '2027-01-01';
    w.phone.counted = { '2026-12-30': 7_000, '2026-12-31': 3_000, '2027-01-01': 100 };
    await board.send();
    assert.deepEqual(w.server.days, w.phone.counted);
  });

  test('tries again after a minute without a connection, but waits when the server refuses', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    const again = async (error: number, wait: number) => {
      w.phone.now += SEND_EVERY_MS;
      w.server.error = error;
      await board.send();
      w.server.error = null;
      const before = w.server.sends.length;
      w.phone.now += wait;
      await board.send();
      return w.server.sends.length - before;
    };
    assert.equal(await again(0, SEND_RETRY_MS), 1);
    assert.equal(await again(429, SEND_RETRY_MS), 0);
  });

  test('goes on when the clock was set back', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    w.phone.now -= 30 * 86_400_000;
    await board.send();
    assert.equal(w.server.sends.length, 2);
  });

  test('stops when the server says this person left on another phone', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    w.server.joined = false;
    w.phone.now += SEND_EVERY_MS;
    await board.send();
    w.phone.now += SEND_EVERY_MS;
    await board.send();
    assert.equal(w.server.sends.length, 2);
  });

  test('sends nothing without a counter or before its first step', async () => {
    w.phone.counted = null;
    await board.join();
    w.phone.counted = {};
    await board.send(true);
    assert.deepEqual(w.server.sends, []);
  });

  test('never sends one account’s steps for another', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    w.phone.now += SEND_EVERY_MS;
    const late = board.send();
    board.attach('someone-else');
    await late;
    await board.send(true);
    assert.equal(w.server.sends.length, 1);
    assert.equal(board.getState().board, null);
  });
});

describe('days', () => {
  beforeEach(async () => {
    w.phone.counted = { '2026-12-30': 8_000 };
    await board.join();
    w.phone.now += SEND_EVERY_MS;
  });

  test('across midnight, the day that ended still gets its last steps', async () => {
    w.phone.today = '2026-12-31';
    w.phone.counted = { '2026-12-30': 8_250, '2026-12-31': 40 };
    await board.send();
    assert.deepEqual(w.server.days, { '2026-12-30': 8_250, '2026-12-31': 40 });
  });

  test('after a restart, a counter that lost some steps lowers no day', async () => {
    w.phone.counted = { '2026-12-30': 7_900 };
    await board.send();
    assert.deepEqual(w.server.days, { '2026-12-30': 8_000 });
  });

  test('after flying west, the day it already was somewhere else waits', async () => {
    w.phone.today = '2026-12-31';
    w.phone.counted = { '2026-12-30': 8_000, '2026-12-31': 500 };
    await board.send();
    w.phone.now += SEND_EVERY_MS;
    w.phone.today = '2026-12-30';
    w.phone.counted = { '2026-12-30': 9_000, '2026-12-31': 500 };
    await board.send();
    assert.deepEqual(w.server.sends.at(-1), { '2026-12-30': 9_000 });
    assert.deepEqual(w.server.days, { '2026-12-30': 9_000, '2026-12-31': 500 });
  });
});

describe('the list', () => {
  test('learns that this person joined on another phone', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    w.server.joined = true;
    await board.refresh();
    await board.send();
    assert.equal(w.server.sends.length, 1);
  });

  test('stays on screen without a connection, and hides on a server without it', async () => {
    await board.refresh();
    assert.deepEqual(board.getState(), { board: EMPTY, status: 'ready' });
    w.server.error = 0;
    await board.refresh();
    assert.deepEqual(board.getState(), { board: EMPTY, status: 'failed' });
    w.server.error = 404;
    await board.refresh();
    assert.equal(board.getState().status, 'missing');
  });

  test('leaving deletes the days and stops the sending, and says so when it fails', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    w.server.error = 0;
    await assert.rejects(board.leave());
    assert.equal(w.kept.get('me')?.joined, true);
    w.server.error = null;
    await board.leave();
    assert.deepEqual([w.server.days, board.getState().board], [{}, EMPTY]);
    await board.send(true);
    assert.equal(w.server.sends.length, 1);
  });
});
