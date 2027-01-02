import assert from 'node:assert/strict';
import { test } from 'node:test';

import { backTo, barTabs, markedTab, parsePicks, startingPicks, stepTo, swapPick } from '../navTabs.ts';
import type { Choice } from '../navTabs.ts';

const only = (...on: Choice[]) => (tab: Choice) => on.includes(tab);
const all = () => true;

test('after an update the bar starts with the modules it showed', () => {
  assert.deepEqual(startingPicks(only('gym', 'nutrition', 'chat')), ['gym', 'nutrition']);
  assert.deepEqual(startingPicks(only('nutrition', 'phone', 'vault', 'files', 'chat')), ['nutrition', 'phone']);
  assert.deepEqual(startingPicks(only('vault', 'files')), ['vault', 'files']);
  assert.deepEqual(startingPicks(only('nutrition', 'walk')), ['nutrition', 'walk']);
});

test('analytics, which the older bar always had, fills an empty place', () => {
  assert.deepEqual(startingPicks(only('chat', 'analytics')), ['chat', 'analytics']);
  assert.deepEqual(startingPicks(only('analytics')), ['analytics']);
});

test('analytics and chats with friends never take a place from a module', () => {
  assert.deepEqual(startingPicks(all), ['gym', 'nutrition']);
  assert.deepEqual(startingPicks(only('messages', 'analytics')), ['analytics']);
});

test('the choice comes back from storage, without what this app does not know', () => {
  assert.equal(parsePicks(null), null);
  assert.equal(parsePicks('gym'), null);
  assert.deepEqual(parsePicks([]), []);
  assert.deepEqual(parsePicks(['walk', 'gym']), ['walk', 'gym']);
  assert.deepEqual(parsePicks(['walk', 'walk', 'index', 'all', 7, 'sleep']), ['walk']);
  assert.deepEqual(parsePicks(['walk', 'gym', 'vault']), ['walk', 'gym']);
});

test('today, plans and all stand around the two that were chosen', () => {
  assert.deepEqual(barTabs(['gym', 'walk'], all), ['index', 'plans', 'gym', 'walk', 'all']);
  assert.deepEqual(barTabs([], all), ['index', 'plans', 'all']);
});

test('a chosen module that is switched off leaves the bar and keeps its place', () => {
  assert.deepEqual(barTabs(['gym', 'walk'], only('walk')), ['index', 'plans', 'walk', 'all']);
  assert.deepEqual(barTabs(['gym', 'walk'], all), ['index', 'plans', 'gym', 'walk', 'all']);
});

test('a third choice takes the place of the first', () => {
  assert.deepEqual(swapPick(['gym', 'nutrition'], 'walk'), { picks: ['nutrition', 'walk'], out: 'gym' });
  assert.deepEqual(swapPick(['gym', 'nutrition'], 'nutrition'), { picks: ['gym'], out: null });
  assert.deepEqual(swapPick(['gym'], 'walk'), { picks: ['gym', 'walk'], out: null });
  assert.deepEqual(swapPick([], 'vault'), { picks: ['vault'], out: null });
});

test('the bar marks All for a page that is not in it', () => {
  const bar = barTabs(['gym', 'nutrition'], all);
  assert.equal(markedTab('gym', bar), 'gym');
  assert.equal(markedTab('analytics', bar), 'all');
});

const bar = barTabs(['gym', 'nutrition'], all);
const walked = (...tabs: Parameters<typeof stepTo>[1][]) => tabs.reduce<ReturnType<typeof stepTo>>((trail, tab) => stepTo(trail, tab, bar), []);

test('back from a page outside the bar leads to where it was opened', () => {
  assert.equal(backTo(walked('index', 'all', 'analytics'), bar), 'all');
  assert.equal(backTo(walked('index', 'plans', 'walk'), bar), 'plans');
  assert.equal(backTo(walked('plans', 'walk', 'vault'), bar), 'walk');
});

test('after a link from outside the app back leads to All', () => {
  assert.equal(backTo(walked('analytics'), bar), 'all');
});

test('pages of the bar keep the phone’s own way back', () => {
  assert.equal(backTo(walked('all', 'analytics', 'gym'), bar), null);
  assert.equal(backTo([], bar), null);
});

test('going back shortens the way, so two pages never lead to each other for ever', () => {
  const trail = walked('all', 'analytics', 'walk', 'analytics');
  assert.deepEqual(trail, ['all', 'analytics']);
  assert.equal(backTo(trail, bar), 'all');
});
