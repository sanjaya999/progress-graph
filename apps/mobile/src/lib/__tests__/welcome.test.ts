import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newRecord, pagesOf, placeOf, readRecord, wasJustMade } from '../welcome/record.ts';

const { createGoalSchema } = await import('@progress-graph/core');
const { IDEAS, copiesOf, failureText, goalOf, offered, savePicks, startText, stillToSave, toggled, withOwn } = await import('../welcome/goals.ts');

const NOW = Date.parse('2027-01-02T09:00:00.000Z');
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(NOW - minutes * MINUTE).toISOString();

test('an account is new only when the sign-in itself made it', () => {
  const began = NOW - 3 * MINUTE;
  assert.equal(wasJustMade(ago(2), began, NOW), true);
  assert.equal(wasJustMade(ago(0), began, NOW), true);
  // The phone's clock may run a little behind or ahead of the server's.
  assert.equal(wasJustMade(ago(4.5), began, NOW), true);
  assert.equal(wasJustMade(ago(-1.5), began, NOW), true);
  assert.equal(wasJustMade(ago(6), began, NOW), false);
  assert.equal(wasJustMade('2026-01-01T08:00:00.000Z', began, NOW), false);
});

test('an account whose age cannot be told is not new', () => {
  for (const createdAt of [undefined, null, '', 'yesterday', 5, {}]) assert.equal(wasJustMade(createdAt, NOW - MINUTE, NOW), false);
  assert.equal(wasJustMade(ago(1), NaN, NOW), false);
  assert.equal(wasJustMade(ago(-60), NOW - MINUTE, NOW), false);
});

test('every phone is told only what it can do', () => {
  const all = { isAndroid: true, hasAccount: true, isAgain: false };
  assert.deepEqual(pagesOf(all), ['goal', 'gym', 'food', 'walk', 'days', 'friends', 'rest', 'truth', 'start']);
  assert.ok(!pagesOf({ ...all, isAndroid: false }).includes('walk'));
  assert.ok(!pagesOf({ ...all, hasAccount: false }).includes('friends'));
  assert.equal(pagesOf({ ...all, isAgain: true }).at(-1), 'truth');
});

test('what was left is read back, with its page and picks', () => {
  const left = { ...newRecord(NOW - 60 * MINUTE), page: 'start' as const, picks: ['Read 10 pages'], own: ['Call mum'], saved: [] };
  assert.deepEqual(readRecord(JSON.parse(JSON.stringify(left)), NOW), left);
  assert.deepEqual(readRecord({ began: NOW, page: 'gone', picks: [1, 'Read 10 pages'], own: null }, NOW), { ...newRecord(NOW), picks: ['Read 10 pages'] });
});

test('nothing stored, something unreadable or something old shows nothing', () => {
  for (const raw of [null, undefined, 'open', 7, [], {}, { began: 'now' }]) assert.equal(readRecord(raw, NOW), null);
  assert.equal(readRecord(newRecord(NOW - 8 * 86_400_000), NOW), null);
});

test('a page this phone does not have leads to the one before it', () => {
  const offline = pagesOf({ isAndroid: false, hasAccount: false, isAgain: false });
  assert.equal(offline[placeOf('friends', offline)], 'days');
  assert.equal(offline[placeOf('walk', offline)], 'food');
  assert.equal(offline[placeOf('start', offline)], 'start');
  assert.equal(placeOf('goal', offline), 0);
});

test('goals are picked, taken back and written', () => {
  assert.deepEqual(toggled(toggled([], IDEAS[0]), IDEAS[1]), [IDEAS[0], IDEAS[1]]);
  assert.deepEqual(toggled([IDEAS[0], IDEAS[1]], IDEAS[0]), [IDEAS[1]]);
  const none = { own: [], picks: [] };
  assert.deepEqual(withOwn(none, '  Call   mum '), { own: ['Call mum'], picks: ['Call mum'] });
  assert.deepEqual(withOwn(none, '   '), none);
  assert.deepEqual(withOwn(none, 'read 10 PAGES'), { own: [], picks: ['Read 10 pages'] });
  const twice = withOwn(withOwn(none, 'Call mum'), 'call mum');
  assert.deepEqual(twice, { own: ['Call mum'], picks: ['Call mum'] });
  assert.equal(withOwn(none, 'x'.repeat(200)).own[0].length, 120);
});

test('the server takes every goal the page can offer', () => {
  for (const title of offered(['x'.repeat(120)])) assert.ok(createGoalSchema.safeParse(goalOf(title)).success, title);
});

/** An account that keeps what it is sent; `fail` decides what goes wrong with a goal. */
function account(fail: (title: string) => 'refuse' | 'lose the answer' | 'send it twice' | null = () => null) {
  const there: Array<{ id: string; title: string }> = [];
  const sent: string[] = [];
  const keep = (title: string) => there.push({ id: `${title} ${there.length}`, title });
  return {
    sent,
    titles: () => there.map(({ title }) => title),
    list: async () => [...there],
    create: async ({ title }: { title: string }) => {
      sent.push(title);
      const wrong = fail(title);
      if (wrong !== 'refuse') keep(title);
      if (wrong === 'send it twice') keep(title);
      else if (wrong) throw new Error(wrong);
    },
    remove: async (id: string) => void there.splice(there.findIndex((goal) => goal.id === id), 1),
  };
}
const choice = { own: ['Call mum'], picks: ['Call mum', IDEAS[2], IDEAS[0]] };
const PICKED = [IDEAS[0], IDEAS[2], 'Call mum'];

test('the picks are saved once each, in the order of the page', async () => {
  const goals = account();
  assert.deepEqual(await savePicks(choice, goals), { saved: PICKED, error: null });
  assert.deepEqual(goals.titles(), PICKED);
  await savePicks(choice, goals);
  assert.deepEqual(goals.titles(), PICKED);
});

test('when one fails the rest wait, and another try saves only those', async () => {
  let broken = true;
  const goals = account((title) => (broken && title === IDEAS[2] ? 'refuse' : null));
  const first = await savePicks(choice, goals);
  assert.deepEqual(first.saved, [IDEAS[0]]);
  assert.match(String(first.error), /refuse/);
  broken = false;
  const second = await savePicks(choice, goals);
  assert.deepEqual([...second.saved].sort(), [...PICKED].sort());
  assert.equal(second.error, null);
  assert.deepEqual(goals.titles(), PICKED);
});

test('a goal whose answer was lost on the way is not saved again', async () => {
  let broken = true;
  const goals = account(() => (broken ? 'lose the answer' : null));
  await savePicks(choice, goals);
  broken = false;
  await savePicks(choice, goals);
  assert.deepEqual(goals.titles(), PICKED);
});

test('a goal the phone sent twice by itself is there once', async () => {
  const goals = account((title) => (title === IDEAS[2] ? 'send it twice' : null));
  assert.deepEqual(await savePicks(choice, goals), { saved: PICKED, error: null });
  assert.deepEqual(goals.titles(), PICKED);
});

test('a goal that is not picked is never touched, also if there are two', () => {
  const twins = ['Gym', 'Gym', IDEAS[0]].map((title, index) => ({ id: String(index), title }));
  assert.deepEqual(copiesOf([IDEAS[0]], twins), []);
});

test('with no internet nothing is sent and the reason is kept', async () => {
  const goals = { ...account(), list: async () => { throw new Error('no internet'); } };
  const { saved, error } = await savePicks(choice, goals);
  assert.deepEqual(saved, []);
  assert.match(String(error), /no internet/);
  assert.deepEqual(goals.sent, []);
});

test('no picks ask for nothing', async () => {
  const goals = { ...account(), list: async () => assert.fail('asked') };
  assert.deepEqual(await savePicks({ own: [], picks: [] }, goals), { saved: [], error: null });
  assert.deepEqual(stillToSave(choice, ['call  MUM']), [IDEAS[0], IDEAS[2]]);
});

test('the button and the line above it', () => {
  assert.equal(startText(0, false), 'Go to Today');
  assert.equal(startText(1, false), 'Start with 1 goal');
  assert.equal(startText(3, false), 'Start with 3 goals');
  assert.equal(startText(3, true), 'Try again');
  assert.equal(startText(0, true), 'Go to Today');
  assert.equal(failureText({ saved: 0, picked: 3, isOffline: true }), 'No internet, so they are not saved yet. Your picks stay here.');
  assert.equal(failureText({ saved: 0, picked: 3, isOffline: false }), 'They are not saved yet. Your picks stay here.');
  assert.equal(failureText({ saved: 1, picked: 3, isOffline: true }), '1 of 3 are saved. Try again for the rest.');
});
