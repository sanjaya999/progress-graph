import './socialImports.ts';

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';

import type { Conversation, MessagePage, SocialMessage } from '@progress-graph/core';

const { decryptMedia, encryptMedia, DecryptError } = await import('@progress-graph/core');
const { EPOCH_ATTEMPTS, epochConflict, withEpoch } = await import('../social/epochs.ts');
const { decodeBase64, encodeBase64, openMedia, sealMedia } = await import('../social/mediaCrypto.ts');
const { compressionSteps, evictions, fitEdge, refuseFile, sentMime, squeeze, isDrawable, isDrawableBlur, pictureSize } = await import('../social/mediaPlan.ts');
const { buildNotice, callNoticeId, chatLink, isSocialNotice, noticeId, noticeMessages } = await import('../social/notice.ts');
const { createMessageOutbox, retryDelay } = await import('../social/outbox.ts');
const { createReceipts, RECEIPT_BATCH } = await import('../social/receipts.ts');
const { createLiveSocket, reconnectDelay } = await import('../social/socket.ts');
const { applyChanges, applyLatest, applyLive, applyOlder, EMPTY_WINDOW, mergeConversation, planPull, RESET_AFTER_REVS, withMessage, withReceipt } =
  await import('../social/sync.ts');
const { createTypingList, createTypingSender } = await import('../social/typing.ts');
const { cleanName } = await import('../social/names.ts');
const { bodyLine, chatTitle, groupReactions, readersBySeq, sendState, systemLine } = await import('../social/view.ts');

const random = (length: number) => new Uint8Array(randomBytes(length));
const noWait = async () => {};
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

const message = (seq: number, rev = seq, more: Partial<SocialMessage> = {}): SocialMessage => ({
  id: `m${seq}`,
  conversationId: 'c1',
  seq,
  rev,
  senderId: 'bo',
  createdAt: `2026-12-25T08:00:${String(seq % 60).padStart(2, '0')}.000Z`,
  editedAt: null,
  deletedAt: null,
  epoch: 1,
  ciphertext: 'x',
  system: null,
  reactions: [],
  ...more,
});

const page = (messages: SocialMessage[], rev: number, hasMore = false): MessagePage => ({ messages, rev, hasMore });

const member = (id: string, deliveredSeq = 0, seenSeq = 0) => ({
  person: { id, username: id, name: `${id[0].toUpperCase()}${id.slice(1)} Rai`, avatarUrl: null, bio: null, publicKey: null, keyVersion: 1 },
  role: 'member' as const,
  deliveredSeq,
  seenSeq,
  compare: false,
});

const conversation = (more: Partial<Conversation> = {}): Conversation => ({
  id: 'c1',
  kind: 'dm',
  titleCiphertext: null,
  titleEpoch: null,
  epoch: 1,
  needsRotation: false,
  lastSeq: 3,
  rev: 3,
  members: [member('me'), member('bo')],
  lastMessage: message(3),
  unread: 0,
  muted: false,
  call: null,
  updatedAt: '2026-12-25T08:00:03.000Z',
  ...more,
});

/** Timers run by hand, soonest first. */
function manualTimers() {
  let now = 0;
  let list: Array<{ at: number; task: () => void }> = [];
  return {
    now: () => now,
    waiting: () => list.map((timer) => timer.at - now),
    schedule(delayMs: number, task: () => void) {
      const timer = { at: now + delayMs, task };
      list.push(timer);
      return () => {
        list = list.filter((other) => other !== timer);
      };
    },
    async pass(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = list.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        list = list.filter((timer) => timer !== due);
        now = due.at;
        due.task();
        await settle();
      }
      now = end;
    },
  };
}

class Failure extends Error {
  status: number;
  code?: string;
  constructor(status: number, code?: string) {
    super(code ?? `HTTP ${status}`);
    this.status = status;
    this.code = code;
  }
}

describe('sync', () => {
  test('the newest page starts the held run; an older one extends it to the start', () => {
    const first = applyLatest(page([message(9), message(8)], 12, true));
    assert.deepEqual(first.window, { syncedRev: 12, oldestSeq: 8 });
    const older = applyOlder(first.window, page([message(7), message(6)], 13, true));
    assert.deepEqual(older.window, { syncedRev: 12, oldestSeq: 6 });
    assert.equal(applyOlder(older.window, page([message(5)], 13)).window.oldestSeq, 0);
    assert.deepEqual(applyLatest(page([], 0)).window, { syncedRev: 0, oldestSeq: 0 });
  });

  test('changes count as applied only as far as they were read', () => {
    const window = { syncedRev: 10, oldestSeq: 5 };
    const part = applyChanges(window, page([message(2, 11), message(6, 12)], 40, true));
    assert.equal(part.window.syncedRev, 12);
    // Seq 2 is below the held run, so it comes with its own page.
    assert.deepEqual(part.keep.map((item) => item.seq), [6]);
    assert.equal(applyChanges(window, page([message(6, 12)], 40)).window.syncedRev, 40);
  });

  test('a live message either follows on, repeats, or shows that one was missed', () => {
    const window = { syncedRev: 10, oldestSeq: 0 };
    const next = applyLive(window, message(11, 11), 11);
    assert.deepEqual([next.window.syncedRev, next.resync, next.keep.length], [11, false, 1]);
    const gap = applyLive(window, message(13, 13), 13);
    assert.deepEqual([gap.window.syncedRev, gap.resync, gap.keep.length], [10, true, 1]);
    const again = applyLive(window, message(9, 9), 9);
    assert.deepEqual([again.window.syncedRev, again.resync], [10, false]);
    assert.deepEqual(applyLive(EMPTY_WINDOW, message(1), 1), { window: EMPTY_WINDOW, keep: [], resync: true });
  });

  test('a phone far behind starts over instead of replaying', () => {
    assert.deepEqual(planPull(EMPTY_WINDOW, 5), { kind: 'latest' });
    assert.deepEqual(planPull({ syncedRev: 5, oldestSeq: 0 }, 5), { kind: 'none' });
    assert.deepEqual(planPull({ syncedRev: 5, oldestSeq: 0 }, 9), { kind: 'changes', sinceRev: 5 });
    assert.deepEqual(planPull({ syncedRev: 5, oldestSeq: 0 }, 6 + RESET_AFTER_REVS), { kind: 'latest' });
  });

  test('unread counts new messages from others, once, and never system ones', () => {
    let row = withMessage(conversation(), message(4, 4), 4, 'me');
    row = withMessage(row, message(4, 4), 4, 'me');
    assert.equal(row.unread, 1);
    row = withMessage(row, message(5, 5, { senderId: 'me' }), 5, 'me');
    row = withMessage(row, message(6, 6, { system: { type: 'left' } }), 6, 'me');
    assert.deepEqual([row.unread, row.lastSeq, row.rev], [1, 6, 6]);
    row = withReceipt(row, { userId: 'me', seenSeq: 6 }, 'me');
    assert.equal(row.unread, 0);
  });

  test('an edit of the last message replaces it; an edit of an old one does not', () => {
    const edited = withMessage(conversation(), message(3, 7, { ciphertext: 'y' }), 7, 'me');
    assert.equal(edited.lastMessage?.ciphertext, 'y');
    assert.equal(withMessage(edited, message(1, 8), 8, 'me').lastMessage?.seq, 3);
  });

  test('a list read before a live message does not undo it', () => {
    const held = withMessage(conversation(), message(4, 4), 4, 'me');
    const merged = mergeConversation(held, conversation({ members: [member('me', 3, 3), member('cy')] }), 'me');
    assert.deepEqual([merged.lastSeq, merged.rev, merged.unread], [4, 4, 1]);
    assert.deepEqual(merged.members.map((item) => item.person.id), ['me', 'cy']);
  });

  test('switching read receipts off hides the position, and it cannot go back otherwise', () => {
    const held = conversation({ members: [member('me', 3, 3), member('bo', 3, 2)] });
    const seen = (seq: number) => mergeConversation(held, conversation({ members: [member('me'), member('bo', 1, seq)] }), 'me').members;
    assert.deepEqual([seen(1)[1].seenSeq, seen(1)[1].deliveredSeq, seen(1)[0].seenSeq], [2, 3, 3]);
    assert.equal(seen(0)[1].seenSeq, 0);
  });
});

describe('outbox', () => {
  interface Item {
    id: string;
    conversationId: string;
  }
  function setup(send: (item: Item) => Promise<void>) {
    const timers = manualTimers();
    const stored = new Map<string, unknown>();
    const make = () =>
      createMessageOutbox<{ text: string }>({
        save: async (item) => void stored.set(item.id, structuredClone(item)),
        remove: async (item) => void stored.delete(item.id),
        send,
        schedule: timers.schedule,
        onChange: () => {},
        random: () => 1,
      });
    const add = (outbox: ReturnType<typeof make>, id: string, conversationId = 'c1') =>
      outbox.add({ id, conversationId, createdAt: '2026-12-25T08:00:00Z', body: { text: id } });
    return { timers, stored, make, add };
  }

  test('sends each chat in order, and one stuck chat does not hold another', async () => {
    const sent: string[] = [];
    let online = false;
    const { make, add, timers, stored } = setup(async ({ id, conversationId }) => {
      if (conversationId === 'c1' && !online) throw new Failure(0);
      sent.push(id);
    });
    const outbox = make();
    outbox.start();
    await add(outbox, 'a');
    await add(outbox, 'b');
    await add(outbox, 'z', 'c2');
    await settle();
    assert.deepEqual(sent, ['z']);
    online = true;
    await timers.pass(2_000);
    assert.deepEqual(sent, ['z', 'a', 'b']);
    assert.equal(stored.size, 0);
  });

  test('ignores the same id twice and never sends two at once', async () => {
    let running = 0;
    let most = 0;
    const sent: string[] = [];
    const { make, add } = setup(async ({ id }) => {
      most = Math.max(most, ++running);
      await settle();
      running--;
      sent.push(id);
    });
    const outbox = make();
    outbox.start();
    await Promise.all([add(outbox, 'a'), add(outbox, 'a'), add(outbox, 'b')]);
    await outbox.kick();
    await outbox.kick();
    assert.deepEqual(sent, ['a', 'b']);
    assert.equal(most, 1);
  });

  test('keeps waiting without a connection, but gives up after repeated server errors', async () => {
    let status = 0;
    let tries = 0;
    const { make, add, timers } = setup(async () => {
      tries++;
      throw new Failure(status);
    });
    const outbox = make();
    outbox.start();
    await add(outbox, 'a');
    await timers.pass(60 * 60_000);
    assert.ok(tries > 10);
    assert.equal(outbox.get('a')?.state, 'waiting');
    status = 500;
    await timers.pass(60 * 60_000);
    assert.equal(outbox.get('a')?.state, 'failed');
  });

  test('steps over a refused message, and restores what was stored', async () => {
    const sent: string[] = [];
    let refused = true;
    const { make, add, stored } = setup(async ({ id }) => {
      if (id === 'a' && refused) throw new Failure(403);
      sent.push(id);
    });
    const outbox = make();
    outbox.start();
    await add(outbox, 'a');
    await add(outbox, 'b');
    await settle();
    assert.deepEqual(sent, ['b']);

    const next = make();
    next.restore([...stored.values()] as Parameters<typeof next.restore>[0]);
    assert.equal(next.get('a')?.state, 'failed');
    refused = false;
    next.start();
    await next.retry('a');
    assert.deepEqual(sent, ['b', 'a']);
  });

  test('waits longer each time, up to five minutes', () => {
    assert.deepEqual([1, 2, 3, 20].map((attempt) => retryDelay(attempt, 1)), [2_000, 4_000, 8_000, 300_000]);
    assert.equal(retryDelay(1, 0), 1_500);
  });
});

describe('epochs', () => {
  test('refreshes and tries again under the new key', async () => {
    let epoch = 1;
    const refreshed: string[] = [];
    const used: number[] = [];
    const result = await withEpoch(
      {
        current: async () => ({ epoch, key: new Uint8Array() }),
        refresh: async (code) => {
          refreshed.push(code);
          epoch++;
        },
      },
      async (current) => {
        used.push(current);
        if (current < 3) throw new Failure(409, current === 1 ? 'stale_epoch' : 'needs_rotation');
        return 'sent';
      },
    );
    assert.equal(result, 'sent');
    assert.deepEqual(used, [1, 2, 3]);
    assert.deepEqual(refreshed, ['stale_epoch', 'needs_rotation']);
  });

  test('gives up after a few, and at once for anything else', async () => {
    let tries = 0;
    const source = { current: async () => ({ epoch: 1, key: new Uint8Array() }), refresh: async () => {} };
    const failing = (error: Error) =>
      withEpoch(source, async () => {
        tries++;
        throw error;
      });
    await assert.rejects(failing(new Failure(409, 'stale_epoch')));
    assert.equal(tries, EPOCH_ATTEMPTS);
    tries = 0;
    await assert.rejects(failing(new Failure(409, 'call_full')));
    await assert.rejects(failing(new Failure(0)));
    assert.equal(tries, 2);
    assert.equal(epochConflict(new Failure(403, 'stale_epoch')), null);
  });
});

describe('receipts', () => {
  const setup = (send: (list: unknown[]) => Promise<void>) => {
    const timers = manualTimers();
    return { timers, receipts: createReceipts({ send, schedule: timers.schedule }) };
  };

  test('are gathered, and only the highest position is sent', async () => {
    const sent: unknown[][] = [];
    const { timers, receipts } = setup(async (list) => void sent.push(list));
    receipts.known('b', { deliveredSeq: 9, seenSeq: 9 });
    receipts.delivered('a', 1);
    receipts.delivered('a', 2);
    receipts.seen('a', 2);
    receipts.delivered('b', 9);
    receipts.delivered('c', 4);
    await timers.pass(5_000);
    assert.deepEqual(sent, [[{ conversationId: 'a', deliveredSeq: 2, seenSeq: 2 }, { conversationId: 'c', deliveredSeq: 4 }]]);
    receipts.seen('a', 1);
    await timers.pass(60_000);
    assert.equal(sent.length, 1);
  });

  test('are sent although the chat already shows them', async () => {
    const sent: unknown[][] = [];
    let answer = () => {};
    const { timers, receipts } = setup((list) => {
      sent.push(list);
      return new Promise((resolve) => (answer = resolve));
    });
    receipts.seen('a', 3);
    receipts.known('a', { deliveredSeq: 3, seenSeq: 3 });
    await timers.pass(1_000);
    assert.deepEqual(sent, [[{ conversationId: 'a', deliveredSeq: 3, seenSeq: 3 }]]);
    // The same while a request is on its way.
    receipts.seen('a', 4);
    receipts.known('a', { deliveredSeq: 4, seenSeq: 4 });
    answer();
    await timers.pass(1_000);
    assert.deepEqual(sent[1], [{ conversationId: 'a', deliveredSeq: 4, seenSeq: 4 }]);
  });

  test('are split into full requests', async () => {
    const sizes: number[] = [];
    const { timers, receipts } = setup(async (list) => void sizes.push(list.length));
    for (let i = 0; i < RECEIPT_BATCH + 5; i++) receipts.delivered(`c${i}`, 1);
    await timers.pass(5_000);
    assert.deepEqual(sizes, [RECEIPT_BATCH, 5]);
  });

  test('are kept for later without a connection', async () => {
    let online = false;
    const sent: unknown[][] = [];
    const { timers, receipts } = setup(async (list) => {
      if (!online) throw new Failure(0);
      sent.push(list);
    });
    receipts.seen('a', 3);
    await timers.pass(1_000);
    online = true;
    receipts.seen('a', 5);
    await timers.pass(60_000);
    assert.deepEqual(sent, [[{ conversationId: 'a', deliveredSeq: 5, seenSeq: 5 }]]);
  });
});

describe('media', () => {
  const limits = { maxEdge: 1280, targetBytes: 100, maxBytes: 200 };

  test('quality drops before size does', () => {
    const steps = compressionSteps(limits);
    assert.equal(steps[0].edge, 1280);
    const firstSmaller = steps.findIndex((step) => step.edge < 1280);
    assert.ok(firstSmaller >= 3);
    steps.forEach((step, i) => i > 0 && assert.ok(step.edge <= steps[i - 1].edge));
  });

  test('stops at the first picture under the target and drops the others', async () => {
    const sizes = [300, 150, 90, 10];
    const discarded: number[] = [];
    let tries = 0;
    const kept = await squeeze(limits, async () => ({ bytes: sizes[tries++] }), ({ bytes }) => void discarded.push(bytes));
    assert.deepEqual([kept.bytes, tries, discarded], [90, 3, [300, 150]]);
  });

  test('accepts the smallest under the hard cap, else refuses', async () => {
    let size = 260;
    assert.equal((await squeeze(limits, async () => ({ bytes: (size -= 10) }), () => {})).bytes <= 200, true);
    const discarded: number[] = [];
    await assert.rejects(squeeze(limits, async () => ({ bytes: 500 }), ({ bytes }) => void discarded.push(bytes)), /too large/);
    assert.equal(discarded.length, compressionSteps(limits).length);
  });

  test('fits the long edge without enlarging', () => {
    assert.deepEqual(fitEdge(4000, 3000, 1280), { width: 1280, height: 960 });
    assert.deepEqual(fitEdge(3000, 4000, 1280), { width: 960, height: 1280 });
    assert.deepEqual(fitEdge(200, 100, 1280), { width: 200, height: 100 });
    assert.deepEqual(fitEdge(9000, 1, 1280), { width: 1280, height: 1 });
  });

  test('says why a GIF or a recording is refused, and names their types one way', () => {
    assert.equal(refuseFile('gif', 1_500_000, 1_500_000), null);
    assert.equal(refuseFile('gif', 2_340_000, 1_500_000), 'This GIF is 2.3 MB. GIFs can be up to 1.5 MB.');
    assert.deepEqual([sentMime('voice', 'audio/x-m4a'), sentMime('voice', 'audio/aac'), sentMime('gif', 'image/webp')], ['audio/mp4', 'audio/aac', 'image/gif']);
  });

  test('the cache drops what was used longest ago, never the file just written', () => {
    const file = (id: string, bytes: number, usedAt: number) => ({ id, name: id, bytes, usedAt, chat: 'c', message: 'm' });
    const files = [file('new', 60, 4), file('old', 30, 1), file('mid', 30, 2), file('late', 30, 3)];
    assert.deepEqual(evictions(files, 100).map((item) => item.id), ['old', 'mid']);
    assert.deepEqual(evictions(files, 150), []);
    // Unused for too long, though everything fits.
    assert.deepEqual(evictions(files, 150, undefined, 3).map((item) => item.id), ['old', 'mid']);
    assert.deepEqual(evictions([file('huge', 500, 0), file('x', 1, 1)], 100, 'huge').map((item) => item.id), ['x']);
  });

  test('names lose what hides or turns text, and keep scripts and emoji that need joiners', () => {
    assert.equal(cleanName('\u202eahsA\u202c'), 'ahsA');
    assert.equal(cleanName('As\u200bha\u00ad\ufeff'), 'Asha');
    assert.equal(cleanName('Asha\n\t Rai  '), 'Asha Rai');
    assert.equal(cleanName('A\u200ds\u200cha\u200d'), 'Asha');
    assert.equal(cleanName('\u3164\u200b'), '');
    assert.equal(cleanName('A\u{e0041}\u{e0042}'), 'A');
    for (const name of ['क्\u200dष', 'می\u200cخواهم', '👩\u200d💻 Asha', '🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}', 'José']) {
      assert.equal(cleanName(name), name);
    }
    assert.equal(cleanName('x'.repeat(100_000)).length, 240);
  });

  test('a picture is measured by its own header before it is decoded', () => {
    const file = (bytes: number[]) => Uint8Array.from([...bytes, ...new Array<number>(Math.max(0, 40 - bytes.length)).fill(0)]);
    const chars = (text: string) => [...text].map((char) => char.charCodeAt(0));
    const webp = (kind: string, rest: number[]) => file([...chars('RIFF'), 0, 0, 0, 0, ...chars('WEBP'), ...chars(kind), 0, 0, 0, 0, ...rest]);
    assert.deepEqual(pictureSize(webp('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 0x00, 0x05, 0xc0, 0x03])), { width: 1280, height: 960 });
    assert.deepEqual(pictureSize(webp('VP8L', [0x2f, 0xff, 0xff, 0xff, 0x0f])), { width: 16_384, height: 16_384 });
    assert.deepEqual(pictureSize(webp('VP8X', [0, 0, 0, 0, 0xff, 0x3f, 0, 0x1f, 0, 0])), { width: 16_384, height: 32 });
    assert.deepEqual(pictureSize(file([...chars('GIF89a'), 0xe0, 1, 0x0e, 1])), { width: 480, height: 270 });
    const png = file([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, ...chars('IHDR'), 0, 0, 0xea, 0x60, 0, 0, 0xea, 0x60]);
    assert.deepEqual(pictureSize(png), { width: 60_000, height: 60_000 });
    const jpeg = file([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xff, 0xc2, 0, 17, 8, 0x03, 0xc0, 0x05, 0x00]);
    assert.deepEqual(pictureSize(jpeg), { width: 1280, height: 960 });

    assert.equal(isDrawable(jpeg), true);
    assert.equal(isDrawable(png), false);
    assert.equal(isDrawable(file(chars('<svg xmlns'))), false);
    assert.equal(pictureSize(file([0xff, 0xd8, 0xff, 0xe0, 0, 0])), null);
    const blur = (bytes: Uint8Array) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
    assert.equal(isDrawableBlur(blur(png)), false);
    assert.equal(isDrawableBlur(blur(file([...chars('GIF89a'), 24, 0, 24, 0]))), true);
  });

  test('files sealed in slices are the ones core seals', async () => {
    for (const size of [0, 1, 15, 16, 17, 32 * 1024, 32 * 1024 + 1, 200_003]) {
      const bytes = random(size);
      const mine = await sealMedia(bytes, random, noWait);
      assert.deepEqual(decryptMedia(mine.sealed, mine.key), bytes);
      const theirs = encryptMedia(bytes, random);
      assert.deepEqual(await openMedia(theirs.sealed, theirs.key, noWait), bytes);
    }
  });

  test('a changed file does not open', async () => {
    const { key, sealed } = await sealMedia(random(70_000), random, noWait);
    for (const at of [0, 5, 30, 69_000, sealed.length - 1]) {
      const broken = sealed.slice();
      broken[at] ^= 1;
      await assert.rejects(openMedia(broken, key, noWait), DecryptError);
    }
    await assert.rejects(openMedia(sealed.slice(0, 20), key, noWait), DecryptError);
  });

  test('base64 in slices matches the platform', async () => {
    for (const size of [0, 1, 2, 3, 48 * 1024, 100_001]) {
      const bytes = random(size);
      const text = Buffer.from(bytes).toString('base64');
      assert.equal(await encodeBase64(bytes, noWait), text);
      assert.deepEqual(await decodeBase64(text, noWait), bytes);
    }
  });
});

describe('notification text', () => {
  const body = (text: string, kinds: Array<'photo' | 'gif' | 'voice'> = []) => ({
    v: 1 as const,
    text,
    media: kinds.map((kind) => ({ id: 'x', kind, key: 'k', mime: 'image/webp', bytes: 1 })),
  });

  test('is due for new messages from others, the last four', () => {
    const list = [1, 2, 3, 4, 5, 6].map((seq) => message(seq));
    assert.deepEqual(noticeMessages(list, 1, 'me').map((item) => item.seq), [3, 4, 5, 6]);
    const quiet = [message(7, 7, { senderId: 'me' }), message(8, 8, { system: { type: 'left' } }), message(9, 9, { deletedAt: 'x' })];
    assert.deepEqual(noticeMessages(quiet, 0, 'me'), []);
  });

  test('names the sender in a group and stands alone in a DM', () => {
    const messages = [{ senderName: 'Asha Rai', body: body('on my way') }, { senderName: 'Bo', body: body('', ['photo', 'photo']) }];
    assert.equal(buildNotice({ id: 'c', kind: 'group', title: 'Runners', messages })?.body, 'Asha: on my way\nBo: 2 photos');
    assert.deepEqual(buildNotice({ id: 'c', kind: 'dm', title: 'Asha Rai', messages: messages.slice(0, 1) }), {
      conversationId: 'c',
      title: 'Asha Rai',
      body: 'on my way',
    });
    assert.equal(buildNotice({ id: 'c', kind: 'dm', title: 'Asha', messages: [{ senderName: 'Asha', body: null }] })?.body, 'New message');
    assert.equal(buildNotice({ id: 'c', kind: 'dm', title: 'Asha', messages: [] }), null);
  });

  test('opens only a chat', () => {
    assert.equal(isSocialNotice('device-link'), true);
    assert.equal(chatLink('/chat/7b2c-11'), '/chat/7b2c-11');
    for (const url of ['/chat/', '/chat/a/../vault', 'https://x.test/chat/a', '/vault', null, 3]) assert.equal(chatLink(url), null);
    assert.ok(isSocialNotice(noticeId('c')) && isSocialNotice(callNoticeId('c')) && !isSocialNotice('goal-1'));
  });
});

describe('socket', () => {
  function setup() {
    const timers = manualTimers();
    const opened: Array<{ url: string; sent: string[]; socket: { onopen: unknown; onmessage: unknown; onclose: unknown } & Record<string, unknown> }> = [];
    const states: boolean[] = [];
    let tickets = 0;
    const live = createLiveSocket({
      address: async () => `wss://live.test/${++tickets}`,
      open(url) {
        const sent: string[] = [];
        const socket = { onopen: null, onmessage: null, onclose: null, onerror: null, send: (data: string) => void sent.push(data), close: () => {} };
        opened.push({ url, sent, socket });
        return socket;
      },
      onEvent: () => {},
      onState: (connected) => void states.push(connected),
      schedule: timers.schedule,
      random: () => 1,
      now: timers.now,
    });
    const fire = (index: number, name: 'onopen' | 'onclose' | 'onmessage', event?: unknown) =>
      (opened[index].socket[name] as ((event: unknown) => void) | null)?.(event);
    return { timers, opened, states, live, fire };
  }

  test('asks for a new address every time and waits longer after each failure', async () => {
    const { timers, opened, states, live, fire } = setup();
    live.start();
    await settle();
    fire(0, 'onopen');
    assert.deepEqual(states, [true]);
    fire(0, 'onclose');
    assert.deepEqual(states, [true, false]);
    assert.deepEqual(timers.waiting(), [1_000]);
    await timers.pass(1_000);
    fire(1, 'onclose');
    assert.deepEqual(timers.waiting(), [2_000]);
    await timers.pass(2_000);
    assert.deepEqual(opened.map(({ url }) => url), ['wss://live.test/1', 'wss://live.test/2', 'wss://live.test/3']);
  });

  test('pings, and replaces a connection that does not answer', async () => {
    const { timers, opened, states, live, fire } = setup();
    live.start();
    await settle();
    fire(0, 'onopen');
    await timers.pass(25_000);
    assert.deepEqual(opened[0].sent, ['ping']);
    fire(0, 'onmessage', { data: 'pong' });
    await timers.pass(25_000);
    assert.equal(opened[0].sent.length, 2);
    await timers.pass(10_000);
    assert.deepEqual(states, [true, false]);
  });

  test('stops for good when no longer wanted', async () => {
    const { timers, opened, live, fire } = setup();
    live.start();
    await settle();
    fire(0, 'onopen');
    live.stop();
    fire(0, 'onclose');
    await timers.pass(600_000);
    assert.equal(opened.length, 1);
    assert.equal(live.send({ t: 'watch', passes: [] }), false);
  });

  test('spreads reconnects, up to a minute apart', () => {
    assert.deepEqual([reconnectDelay(0, 0), reconnectDelay(0, 1), reconnectDelay(20, 1)], [500, 1_000, 60_000]);
  });
});

describe('typing', () => {
  test('is sent at most every three seconds and ends by itself', async () => {
    const timers = manualTimers();
    const sent: boolean[] = [];
    const typing = createTypingSender({ now: timers.now, schedule: timers.schedule, send: (_id, on) => void sent.push(on) });
    for (let i = 0; i < 6; i++) {
      typing.set('c', true);
      await timers.pass(1_000);
    }
    assert.deepEqual(sent, [true, true]);
    await timers.pass(5_000);
    assert.deepEqual(sent, [true, true, false]);
    typing.set('c', false);
    assert.equal(sent.length, 3);
  });

  test('of someone else disappears when they fall silent', async () => {
    const timers = manualTimers();
    let changes = 0;
    const list = createTypingList({ schedule: timers.schedule, onChange: () => void changes++ });
    list.set('c', 'bo', true);
    list.set('c', 'bo', true);
    assert.deepEqual([list.has('c', 'bo'), changes], [true, 1]);
    await timers.pass(8_000);
    assert.deepEqual([list.has('c', 'bo'), changes], [false, 2]);
  });
});

describe('what a chat shows', () => {
  test('titles', () => {
    const group = conversation({ kind: 'group', members: ['me', 'bo', 'cy', 'di', 'el'].map((id) => member(id)) });
    assert.equal(chatTitle(conversation(), 'ignored', 'me'), 'Bo Rai');
    assert.equal(chatTitle(group, ' Runners ', 'me'), 'Runners');
    assert.equal(chatTitle(group, null, 'me'), 'Bo, Cy, Di +1');
  });

  test('lines', () => {
    assert.equal(bodyLine({ text: ' a\n b ' }), 'a b');
    assert.equal(bodyLine({ text: '', media: [{ kind: 'voice' }] }), 'Voice message');
    assert.equal(bodyLine({ text: 'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif' }), 'GIF');
    assert.equal(bodyLine({ text: 'https://example.com/a.gif' }), 'https://example.com/a.gif');
    assert.equal(bodyLine({ text: '', media: [{ kind: 'gif' }, { kind: 'photo' }] }), '2 files');
    const name = (id: string) => (id === 'me' ? 'You' : id);
    assert.equal(systemLine({ type: 'call', callId: 'k', video: false, outcome: 'missed', seconds: 0 }, 'bo', 'me', name), 'Missed voice call');
    assert.equal(systemLine({ type: 'call', callId: 'k', video: true, outcome: 'answered', seconds: 75 }, 'bo', 'me', name), 'Video call · 1:15');
    assert.equal(systemLine({ type: 'joined', userIds: ['cy'] }, 'me', 'me', name), 'You added cy');
    // From a newer or a broken server.
    assert.equal(systemLine({ type: 'pinned' } as never, 'bo', 'me', name), 'The chat changed');
    assert.equal(systemLine({ type: 'joined' } as never, 'bo', 'me', name), 'bo added someone');
  });

  test('ticks follow the slowest member, faces the last message each has read', () => {
    const at = (deliveredSeq: number, seenSeq: number) => ({ deliveredSeq, seenSeq });
    assert.equal(sendState(5, [at(5, 5), at(4, 0)]), 'sent');
    assert.equal(sendState(5, [at(5, 5), at(5, 0)]), 'delivered');
    assert.equal(sendState(5, [at(5, 5), at(5, 6)]), 'seen');
    const readers = readersBySeq([{ seq: 6 }, { seq: 4 }], [member('bo', 9, 5), member('cy', 9, 6), member('di', 9, 0)]);
    assert.deepEqual([...readers].map(([seq, people]) => [seq, people.map((person) => person.id)]), [[4, ['bo']], [6, ['cy']]]);
  });

  test('reactions show at once and disappear with their last person', () => {
    const held = [{ emoji: '👍', userId: 'me' }, { emoji: '🔥', userId: 'bo' }];
    const shown = groupReactions(held, 'me', new Map([['👍', false], ['🔥', true]]));
    assert.deepEqual(shown, [{ emoji: '🔥', userIds: ['bo', 'me'], mine: true }]);
  });
});
