import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { AUTOSAVE_MS, createNoteDrafts, draftKey, noteSaved } from '../noteDrafts.ts';
import type { NoteDrafts } from '../noteDrafts.ts';

const DAY = '2026-12-27';
const NEXT = '2026-12-28';
const note = (text: string, dateKey = DAY) => ({ dateKey, field: 'content' as const, text });
const thanks = (text: string, dateKey = DAY) => ({ dateKey, field: 'gratitude' as const, text });
const settle = () => new Promise((resolve) => setImmediate(resolve));

let shown: NoteDrafts = {};
let stored: string[] = [];
let errors: unknown[] = [];
let timer: { delay: number; run: () => void } | null = null;
/** Each pending store, answered by hand. */
let waiting: Array<{ text: string; ok: () => void; fail: () => void }> = [];

function start() {
  return createNoteDrafts({
    store: ({ text }) =>
      new Promise((ok, fail) => {
        waiting.push({ text, ok: () => ok(), fail: () => fail(new Error('disk full')) });
      }),
    onStored: ({ dateKey, field, text }) => stored.push(`${dateKey} ${field} ${text}`),
    onError: (error) => errors.push(error),
    onChange: (drafts) => {
      shown = drafts;
    },
    schedule: (delay, run) => {
      const mine = { delay, run };
      timer = mine;
      return () => {
        if (timer === mine) timer = null;
      };
    },
  });
}

beforeEach(() => {
  shown = {};
  stored = [];
  errors = [];
  timer = null;
  waiting = [];
});

test('a pause in typing saves the last text once', async () => {
  const drafts = start();
  drafts.write(note('A'), '');
  drafts.write(note('A good day'), '');
  assert.equal(timer?.delay, AUTOSAVE_MS);
  assert.equal(waiting.length, 0, 'nothing is sent while typing');
  timer?.run();
  assert.deepEqual(waiting.map(({ text }) => text), ['A good day']);
  assert.equal(shown[draftKey(DAY, 'content')].text, 'A good day', 'a draft until it is stored');
  waiting[0].ok();
  await settle();
  assert.deepEqual(stored, [`${DAY} content A good day`]);
  assert.deepEqual(shown, {});
});

test('leaving the field twice sends one save', () => {
  const drafts = start();
  drafts.write(note('Once'), '');
  drafts.flush();
  drafts.flush();
  assert.equal(waiting.length, 1);
  assert.equal(timer, null);
});

test('words typed while saving stay a draft and get their own save', async () => {
  const drafts = start();
  drafts.write(note('One'), '');
  drafts.flush();
  drafts.write(note('One two'), '');
  waiting[0].ok();
  await settle();
  assert.equal(shown[draftKey(DAY, 'content')].text, 'One two');
  drafts.flush();
  waiting[1].ok();
  await settle();
  assert.deepEqual(shown, {});
  assert.deepEqual(stored, [`${DAY} content One`, `${DAY} content One two`]);
});

test('a failed save keeps the writing, says so, and can be sent again', async () => {
  const drafts = start();
  drafts.write(note('Keep me'), '');
  drafts.flush();
  waiting[0].fail();
  await settle();
  assert.equal(errors.length, 1);
  assert.deepEqual(stored, []);
  assert.equal(shown[draftKey(DAY, 'content')].text, 'Keep me');
  drafts.flush();
  assert.equal(waiting.length, 2);
  waiting[1].ok();
  await settle();
  assert.deepEqual(shown, {});
});

test('both entries and both days keep their own draft', async () => {
  const drafts = start();
  drafts.write(note('Late night'), '');
  drafts.write(thanks('Tea'), '');
  drafts.write(note('Morning', NEXT), '');
  drafts.flush();
  waiting.forEach(({ ok }) => ok());
  await settle();
  assert.deepEqual(stored, [`${DAY} content Late night`, `${DAY} gratitude Tea`, `${NEXT} content Morning`]);
});

test('typing back to the stored text leaves nothing to save', () => {
  const drafts = start();
  drafts.write(note('Fine!'), 'Fine');
  drafts.write(note('Fine'), 'Fine');
  assert.deepEqual(shown, {});
  assert.equal(timer, null);
});

test('typing back while the change is being stored still saves the old text', async () => {
  const drafts = start();
  drafts.write(note('Fine!'), 'Fine');
  drafts.flush();
  drafts.write(note('Fine'), 'Fine');
  waiting[0].ok();
  await settle();
  drafts.flush();
  assert.deepEqual(waiting.map(({ text }) => text), ['Fine!', 'Fine']);
});

test('an emptied entry is saved as empty', () => {
  const drafts = start();
  drafts.write(note(''), 'Gone');
  drafts.flush();
  assert.deepEqual(waiting.map(({ text }) => text), ['']);
});

test('"Saved" needs text and no draft', () => {
  assert.equal(noteSaved('A good day', undefined), true);
  assert.equal(noteSaved('A good day', note('A good day')), false);
  assert.equal(noteSaved('', undefined), false);
  assert.equal(noteSaved('  \n', undefined), false);
});
