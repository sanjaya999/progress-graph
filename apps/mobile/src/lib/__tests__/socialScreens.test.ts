import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { SocialPerson } from '@progress-graph/core';

import { buildRows, firstUnread, linkParts, newerThan } from '../../features/social/chat/rows.ts';
import type { RowOptions } from '../../features/social/chat/rows.ts';
import { fitted, pinch, REST, settle } from '../../features/social/chat/zoom.ts';
import { nearestDay, plotLines } from '../../features/social/compare/plot.ts';
import { gapText, headline, ordinal } from '../../features/social/compare/standing.ts';
import { mediaGrid, smoothPath, spread, waveform, wavePath } from '../../features/social/geometry.ts';
import { clockTime, dayLabel, duration, keyDay, keyLetter, listTime } from '../../features/social/when.ts';
import type { ChatMessage } from '../social/contract.ts';

const person = (id: string): SocialPerson => ({ id, username: id, name: id, avatarUrl: null, bio: null, publicKey: null, keyVersion: 1 });
const ME = person('me');
const ASHA = person('asha');

/** `minute` counts from 9:00 AM on December 20, local time. */
function message(id: string, sender: SocialPerson, minute: number, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    seq: 1,
    sender,
    mine: sender === ME,
    createdAt: new Date(2026, 11, 20, 9, minute).toISOString(),
    edited: false,
    deleted: false,
    locked: false,
    text: id,
    media: [],
    replyTo: null,
    reactions: [],
    state: sender === ME ? 'sent' : null,
    seenBy: [],
    system: null,
    ...extra,
  };
}

const DM: RowOptions = { isGroup: false, partner: ASHA, unreadFrom: null, unreadCount: 0 };

describe('rows of a chat', () => {
  test('messages by one person within minutes form a run with one time at its end', () => {
    const rows = buildRows([message('c', ASHA, 20), message('b', ASHA, 2), message('a', ASHA, 0)], DM);
    assert.deepEqual(rows.map((row) => [row.key, row.first, row.last, row.showTime]), [
      ['c', true, true, true],
      ['b', false, true, true],
      ['a', true, false, false],
    ]);
  });

  test('a new day, a system line and the unread line each break a run', () => {
    const day = 24 * 60;
    const rows = buildRows(
      [message('d', ASHA, day + 2), message('c', ASHA, day + 1), message('s', ASHA, day, { system: { type: 'left' } }), message('a', ASHA, 0)],
      { ...DM, unreadFrom: 'd', unreadCount: 1 },
    );
    assert.deepEqual(rows.map((row) => row.startsDay), [false, false, true, true]);
    assert.deepEqual(rows.map((row) => row.first), [true, true, true, true]);
    assert.deepEqual(rows.map((row) => row.unread), [1, 0, 0, 0]);
    assert.equal(rows[2].showTime, false);
  });

  test('only the newest message shows its state, and every failed one', () => {
    const rows = buildRows(
      [message('c', ME, 2), message('b', ME, 1, { state: 'failed', seq: null }), message('a', ME, 0)],
      DM,
    );
    assert.deepEqual(rows.map((row) => row.state), ['sent', 'failed', null]);
  });

  test('seen draws the reader: the partner in a direct chat, whoever stopped there in a group', () => {
    const seen = message('a', ME, 0, { state: 'seen' });
    assert.deepEqual(buildRows([seen], DM)[0].readers, [ASHA]);
    assert.deepEqual(buildRows([message('b', ASHA, 1), seen], DM)[1].readers, []);
    const group = { ...DM, isGroup: true, partner: null };
    assert.deepEqual(buildRows([message('b', ASHA, 1, { seenBy: [ASHA] })], group)[0].readers, [ASHA]);
  });

  test('a row keeps its identity until something about it changes', () => {
    const [a, b] = [message('a', ASHA, 0), message('b', ASHA, 1)];
    const before = buildRows([a], DM);
    const known = new Map(before.map((row) => [row.key, row]));
    assert.equal(buildRows([a], DM, known)[0], before[0]);
    const after = buildRows([message('c', ASHA, 60), b, a], DM, known);
    // `a` is no longer the end of its run.
    assert.notEqual(after[2], before[0]);
    const again = buildRows([message('d', ASHA, 90), message('c', ASHA, 60), b, a], DM, new Map(after.map((row) => [row.key, row])));
    assert.equal(again[2], after[1]);
    assert.equal(again[3], after[2]);
  });

  test('five thousand messages are laid out quickly and reuse every old row', () => {
    const many = Array.from({ length: 5_000 }, (_, i) => message(`m${5_000 - i}`, i % 7 < 4 ? ASHA : ME, 5_000 - i));
    const first = buildRows(many, DM);
    const known = new Map(first.map((row) => [row.key, row]));
    const next = buildRows([message('new', ASHA, 6_000), ...many], DM, known);
    assert.equal(next.slice(2).filter((row, i) => row !== first[i + 1]).length, 0);
  });
});

describe('unread', () => {
  const list = [message('e', ASHA, 5, { seq: 5 }), message('d', ME, 4, { seq: 4 }), message('c', ASHA, 3, { seq: 3 }), message('b', ASHA, 2, { seq: 2 })];

  test('the line goes above the oldest unread message by someone else', () => {
    assert.equal(firstUnread(list, 2, 0), 'c');
    assert.equal(firstUnread(list, 9, 3), 'e');
    assert.equal(firstUnread(list, 0, 0), null);
  });

  test('new messages are counted from where the reader left the end', () => {
    assert.equal(newerThan(list, 'c'), 1);
    assert.equal(newerThan(list, 'e'), 0);
    assert.equal(newerThan(list, null), 0);
  });
});

describe('links', () => {
  const urls = (text: string) => linkParts(text).filter((part) => part.url).map((part) => part.url);

  test('punctuation around an address stays outside it', () => {
    assert.deepEqual(urls('see https://a.co/x. ok'), ['https://a.co/x']);
    assert.deepEqual(urls('(www.a.co)'), ['https://www.a.co']);
    assert.deepEqual(urls('https://en.wikipedia.org/wiki/Go_(game)'), ['https://en.wikipedia.org/wiki/Go_(game)']);
  });

  test('nothing but web addresses becomes a link, and no text is lost', () => {
    const text = 'javascript:alert(1) file:///etc intent://x https:// done';
    assert.deepEqual(urls(text), []);
    const mixed = 'a https://b.co, then www.c.co/d?e=1#f!';
    assert.equal(linkParts(mixed).map((part) => part.text).join(''), mixed);
    assert.deepEqual(urls('www.. www.) https://!!'), []);
    // An address that would read backwards ends where the trick begins.
    assert.deepEqual(urls('https://a.co/\u202egnp.exe'), ['https://a.co/']);
  });

  test('no text of the longest allowed length takes long', () => {
    const fill = (start: string, piece: string) => (start + piece.repeat(4_000)).slice(0, 4_000);
    const hostile = [
      fill('https://a.co/', ')'),
      fill('https://a.co/', '.'),
      fill('https://a.co/', ').'),
      fill('https://a.co/', '()'),
      fill('https://a.co/', '('),
      fill('', 'https://'),
      fill('', 'www.'),
      fill('', 'w'),
      fill('', 'http://a '),
      fill('', ' \n'),
    ];
    for (const text of hostile) {
      // The best of three, so a busy machine does not count.
      const took = Math.min(...[1, 2, 3].map(() => {
        const started = performance.now();
        assert.equal(linkParts(text).map((part) => part.text).join(''), text);
        return performance.now() - started;
      }));
      assert.ok(took < 10, `${JSON.stringify(text.slice(0, 20))} took ${took} ms`);
    }
  });
});

describe('times', () => {
  const now = new Date(2026, 11, 25, 15, 0);

  test('the clock has twelve hours', () => {
    assert.equal(clockTime(new Date(2026, 11, 25, 0, 5)), '12:05 AM');
    assert.equal(clockTime(new Date(2026, 11, 25, 12, 30)), '12:30 PM');
    assert.equal(clockTime(new Date(2026, 11, 25, 21, 4)), '9:04 PM');
  });

  test('days are named while recent', () => {
    assert.equal(dayLabel(new Date(2026, 11, 25, 1), now), 'Today');
    assert.equal(dayLabel(new Date(2026, 11, 24, 23), now), 'Yesterday');
    assert.equal(dayLabel(new Date(2026, 11, 21, 9), now), 'Monday');
    assert.equal(dayLabel(new Date(2026, 11, 3, 9), now), 'Dec 3');
    assert.equal(dayLabel(new Date(2025, 11, 3, 9), now), 'Dec 3, 2025');
    assert.equal(listTime(new Date(2026, 11, 21, 9).toISOString(), now), 'Mon');
    assert.equal(listTime(new Date(2026, 11, 25, 9, 7).toISOString(), now), '9:07 AM');
    assert.equal(duration(67.4), '1:07');
  });

  test('a date that is none gives no text instead of a crash', () => {
    for (const text of [clockTime('soon'), dayLabel('soon'), listTime('soon'), keyDay('soon'), keyLetter('soon')]) assert.equal(text, '');
    assert.equal(duration(Number.NaN), '0:00');
  });
});

describe('shapes', () => {
  test('a smooth line stays between its points', () => {
    const path = smoothPath([{ x: 0, y: 100 }, { x: 10, y: 20 }, { x: 20, y: 20 }, { x: 30, y: 80 }]);
    const ys = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((match) => Number(match[2]));
    assert.ok(Math.min(...ys) >= 20 && Math.max(...ys) <= 100);
    assert.ok(path.endsWith('30 80'));
    assert.equal(smoothPath([]), '');
  });

  test('faces at the end of close lines move apart and stay inside', () => {
    const placed = spread([50, 52, 51, 199], 30, 15, 200);
    const sorted = [...placed].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 30 - 1e-9);
    assert.ok(placed[0] < placed[2] && placed[2] < placed[1], 'order is kept');
    assert.ok(sorted[0] >= 15 && sorted[3] <= 200);
    assert.deepEqual(spread([10, 180], 30, 0, 200), [10, 180]);
    const crowded = spread([5, 5, 5, 5, 5], 30, 0, 40);
    assert.ok(Math.max(...crowded) <= 40 && Math.min(...crowded) >= 0);
  });

  test('pictures fill the block without overlapping', () => {
    for (const count of [1, 2, 3, 4, 9]) {
      const grid = mediaGrid(count, 260);
      assert.equal(grid.tiles.length, Math.min(4, count));
      for (const tile of grid.tiles) {
        assert.ok(tile.left + tile.width <= grid.width + 0.01 && tile.top + tile.height <= grid.height + 0.01);
      }
    }
    assert.equal(mediaGrid(9, 260).more, 5);
    assert.ok(mediaGrid(1, 260, 0.2).height <= 325);
  });

  test('levels outside the scale stay inside the drawing', () => {
    assert.equal(wavePath([900, -4, Number.NaN], 100, 20, 2), 'M1 1V19M50 9.5V10.5M99 9.5V10.5');
  });

  test('a recording of any length becomes at most 48 levels', () => {
    assert.equal(waveform(Array.from({ length: 1_000 }, (_, i) => (i === 500 ? 1 : 0))).filter((level) => level === 31).length, 1);
    assert.deepEqual(waveform([0, 1]), [0, 31]);
    assert.deepEqual(waveform([]), []);
    assert.equal(wavePath([0, 31], 100, 20, 2).split('M').length - 1, 2);
  });
});

describe('who leads', () => {
  const name = (id: string) => id;
  const at = (userId: string, rank: number, score: number) => ({ userId, rank, score });

  test('a pair reads as a lead either way', () => {
    assert.equal(headline([at('me', 1, 112), at('asha', 2, 100)], 'me', name), 'You lead by 12');
    assert.equal(headline([at('asha', 1, 104.5), at('me', 2, 100)], 'me', name), 'asha leads by 4.5');
    assert.equal(headline([at('asha', 1, 100), at('me', 1, 100)], 'me', name), 'Level');
  });

  test('in a group the place comes first', () => {
    assert.equal(headline([at('asha', 1, 120), at('ben', 2, 110), at('me', 3, 100)], 'me', name), '3rd, 20 behind asha');
    assert.equal(headline([at('me', 1, 120)], 'me', name), '');
    assert.equal(ordinal(11), '11th');
    assert.equal(ordinal(22), '22nd');
    assert.equal(gapText(0.34), '0.3');
  });
});

describe('the lines of Compare', () => {
  const box = { width: 300, height: 200, inset: { top: 20, bottom: 20, left: 10, right: 30 } };
  const plot = (a: number[], b: number[], slots = 7) => plotLines([{ userId: 'a', points: a }, { userId: 'b', points: b }], 100, slots, box, 30);

  test('everyone starts from the same point and a better day is higher', () => {
    const { lines, baseline } = plot([110, 120], [90, 80]);
    assert.deepEqual(lines[0].points[0], lines[1].points[0]);
    assert.equal(lines[0].points[0].y, baseline);
    assert.ok(lines[0].points[2].y < lines[1].points[2].y);
    for (const point of lines.flatMap((line) => line.points)) assert.ok(point.y >= 20 && point.y <= 180);
  });

  test('a line reaches the edge only on the last day', () => {
    const { lines, days } = plot([100, 110], [100, 100]);
    assert.equal(lines[0].face.x, days[1]);
    assert.equal(days[6], 270);
  });

  test('faces of a close race stand apart', () => {
    const { lines } = plot([110], [110]);
    assert.ok(Math.abs(lines[0].face.y - lines[1].face.y) >= 30);
  });

  test('a finger finds the nearest day that has a value', () => {
    assert.equal(nearestDay([10, 20, 30, 40], 24, 4), 1);
    assert.equal(nearestDay([10, 20, 30, 40], 90, 2), 1);
    assert.equal(nearestDay([10, 20], -5, 2), 0);
  });

  test('days read the same in any time zone', () => {
    assert.equal(keyDay('2026-12-14'), 'Mon, Dec 14');
    assert.equal(keyLetter('2026-12-20'), 'S');
  });
});

describe('zooming a picture', () => {
  const screen = { width: 400, height: 800 };

  test('the point between the fingers stays under them', () => {
    const zoom = pinch(REST, 2, { x: 50, y: 40 }, { x: 60, y: 40 });
    assert.deepEqual(zoom, { scale: 2, x: -40, y: -40 });
  });

  test('letting go leaves no gap at an edge', () => {
    const picture = fitted(1, screen);
    assert.deepEqual(picture, { width: 400, height: 400 });
    assert.deepEqual(settle({ scale: 2, x: 500, y: 90 }, picture, screen), { scale: 2, x: 200, y: 0 });
    assert.deepEqual(settle({ scale: 0.8, x: 5, y: 5 }, picture, screen), REST);
  });
});
