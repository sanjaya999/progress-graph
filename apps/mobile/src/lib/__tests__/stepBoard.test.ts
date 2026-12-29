import './socialImports.ts';

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import type { GlobalStepBoard, StepBoard } from '@progress-graph/core';

const { createStepBoard, SEND_EVERY_MS, SEND_RETRY_MS } = await import('../stepBoard/core.ts');

const EMPTY: StepBoard = { joined: false, thisWeek: [], lastWeek: [] };
const NOBODY: GlobalStepBoard = { isShown: false, thisWeek: [], lastWeek: [] };
const START = Date.UTC(2026, 11, 30, 12);

/** One phone and a server that keeps the highest total of a day, like the real one. */
function world() {
  const phone = { now: START, today: '2026-12-30', counted: null as Record<string, number> | null };
  const server = { joined: false, left: false, shown: null as boolean | null, told: 0, autos: 0, days: {} as Record<string, number>, sends: [] as Array<Record<string, number>>, error: null as number | null };
  const kept = new Map<string, { joined: boolean; left?: boolean; asked?: boolean; sentAt: number }>();
  const reach = () => {
    if (server.error !== null) throw Object.assign(new Error('no'), { status: server.error });
  };
  const open = (startsByItself = true) => createStepBoard({
    startsByItself,
    now: () => phone.now,
    today: () => phone.today,
    load: async (account) => kept.get(account) ?? null,
    save: async (account, value) => { kept.set(account, value); },
    countedSteps: async (account) => (account === 'me' ? phone.counted : null),
    onShown: () => { server.told += 1; },
    server: {
      read: async () => { reach(); return { ...EMPTY, joined: server.joined }; },
      readEveryone: async () => { reach(); return { ...NOBODY, isShown: server.joined && server.shown === true }; },
      join: async (_day, { auto, global }) => {
        if (auto) server.autos += 1;
        reach();
        if (!auto) server.left = false;
        server.joined ||= !server.left;
        if (server.joined) server.shown = auto ? server.shown ?? global : global;
        return { joined: server.joined, isShown: server.joined && server.shown === true };
      },
      leave: async () => { reach(); server.joined = false; server.left = true; server.shown = null; server.days = {}; },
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
  test('waits for Join where it may not start by itself, then sends like everywhere', async () => {
    board = w.open(false);
    board.attach('me');
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.send();
    await board.refresh();
    await board.send(true);
    assert.deepEqual([w.server.joined, w.server.autos, w.server.sends.length], [false, 0, 0]);
    await board.join();
    assert.deepEqual([w.server.joined, w.server.shown, w.server.days], [true, true, { '2026-12-30': 4_000 }]);
    await board.send();
    assert.equal(w.server.sends.length, 1);
    w.phone.now += SEND_EVERY_MS;
    await board.send();
    assert.deepEqual([w.server.sends.length, w.server.autos, w.server.told], [2, 0, 0]);
  });

  test('sends for someone who joined on another phone, without starting anything by itself', async () => {
    board = w.open(false);
    board.attach('me');
    w.server.joined = true;
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.refresh();
    await board.send();
    await board.send();
    assert.deepEqual([w.server.sends.length, w.server.autos, w.server.shown], [1, 0, null]);
  });

  test('starts by itself once the phone may count steps', async () => {
    await board.send();
    assert.deepEqual([w.server.joined, w.server.autos], [false, 0]);
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.send();
    assert.deepEqual([w.server.joined, w.server.days], [true, { '2026-12-30': 4_000 }]);
    await board.refresh();
    w.phone.now += SEND_EVERY_MS;
    await board.send();
    assert.deepEqual([w.server.autos, w.server.sends.length], [1, 2]);
  });

  test('does not start again after it was turned off here, on another phone, or before an update', async () => {
    w.phone.counted = { '2026-12-30': 4_000 };
    await board.join();
    await board.leave();
    const reopened = w.open();
    reopened.attach('me');
    for (const phone of [board, reopened]) await phone.send(true);
    assert.deepEqual([w.server.joined, w.server.autos], [false, 0]);

    // Another phone asks once, and the server says no.
    w.kept.clear();
    const other = w.open();
    other.attach('me');
    for (let i = 0; i < 3; i++) {
      await other.send(true);
      await other.refresh();
    }
    assert.deepEqual([w.server.joined, w.server.autos, w.server.sends.length], [false, 1, 1]);

    w.kept.set('me', { joined: false, sentAt: 0 });
    const updated = w.open();
    updated.attach('me');
    await updated.send(true);
    assert.equal(w.server.autos, 1);

    // The person's own tap brings it back.
    await updated.join();
    assert.deepEqual([w.server.joined, w.kept.get('me')?.left], [true, false]);
  });

  test('waits for a profile, and asks again after a minute', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    w.server.error = 409;
    await board.send();
    await board.send();
    assert.equal(w.server.autos, 1);
    w.server.error = null;
    w.phone.now += SEND_RETRY_MS;
    await board.send();
    assert.deepEqual([w.server.joined, w.server.days], [true, { '2026-12-30': 10 }]);
  });

  test('starts at once with joining, then goes at most every 15 minutes, also after the app was closed', async () => {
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

  test('stops when this person turned it off on another phone', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    w.server.joined = false;
    w.server.left = true;
    for (let i = 0; i < 4; i++) {
      w.phone.now += SEND_EVERY_MS;
      await board.send();
    }
    assert.deepEqual([w.server.sends.length, w.server.autos, w.server.joined], [2, 1, false]);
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
    const now = () => [board.getState().board, board.getState().status];
    assert.deepEqual(now(), [EMPTY, 'ready']);
    w.server.error = 0;
    await board.refresh();
    assert.deepEqual(now(), [EMPTY, 'failed']);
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

describe('everyone', () => {
  test('puts someone on it once, says so, and does not wait for the next sending', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    // As an earlier version left it, a minute after it sent.
    w.server.joined = true;
    w.kept.set('me', { joined: true, left: false, sentAt: START - 60_000 });
    await board.send();
    assert.deepEqual([w.server.shown, w.server.told, w.server.autos], [true, 1, 1]);
    w.phone.now += SEND_EVERY_MS;
    await board.send();
    assert.deepEqual([w.server.told, w.server.autos], [1, 1]);
  });

  test('leaves someone alone who turned it off, here or on another phone', async () => {
    w.phone.counted = { '2026-12-30': 10 };
    await board.join();
    assert.equal(board.getState().everyone?.isShown, true);
    await board.setShown(false);
    assert.equal(board.getState().everyone?.isShown, false);
    w.kept.clear();
    const other = w.open();
    other.attach('me');
    await other.send();
    assert.deepEqual([w.server.joined, w.server.shown, w.server.told], [true, false, 0]);
    await other.setShown(true);
    assert.deepEqual([w.server.shown, other.getState().everyone?.isShown], [true, true]);
  });

  test('is not there on an older server, and stays on screen without a connection', async () => {
    await board.join();
    w.server.error = 0;
    await board.refreshEveryone();
    assert.deepEqual([board.getState().everyone?.isShown, board.getState().everyoneStatus], [true, 'failed']);
    w.server.error = 400;
    await board.refreshEveryone();
    assert.equal(board.getState().everyoneStatus, 'missing');
  });
});
