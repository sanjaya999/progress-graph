import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AssistantAction, AssistantMessage } from '@progress-graph/core';

import { cacheRateLabel, chatReducer, clientContext, EMPTY_CHAT, NdjsonParser, plainText } from '../assistantChat.ts';
import type { ChatEvent, ChatState } from '../assistantChat.ts';

const message = (seq: number, role: 'user' | 'assistant', text: string, actions: AssistantAction[] = []): AssistantMessage =>
  ({ seq, role, text, createdAt: '2026-12-05T09:30:00.000Z', actions });
const action = (toolCallId: string, status: AssistantAction['status']): AssistantAction =>
  ({ toolCallId, name: 'log_water', effect: 'write', summary: 'Log 500 ml of water on 2026-12-05', status });

function run(events: ChatEvent[], state: ChatState = EMPTY_CHAT) {
  return events.reduce(chatReducer, state);
}

test('NDJSON lines split across chunks parse once each, and junk lines are skipped', () => {
  const parser = new NdjsonParser();
  const text = '{"type":"delta","text":"Hi"}\nnot json\n{"type":"done"}';
  const events = [...parser.push(text.slice(0, 9)), ...parser.push(text.slice(9, 40)), ...parser.push(text.slice(40)), ...parser.end()];
  assert.deepEqual(events, [{ type: 'delta', text: 'Hi' }, { type: 'done' }]);
});

test('a streamed turn shows the draft, read captions, then the stored reply', () => {
  const streaming = run([
    { type: 'start' },
    { type: 'user', message: message(0, 'user', 'How am I doing?') },
    { type: 'tool', name: 'get_overview', summary: 'Read your overview' },
    { type: 'delta', text: 'You are ' },
    { type: 'delta', text: 'climbing.' },
  ]);
  assert.equal(streaming.busy, true);
  assert.equal(streaming.draft, 'You are climbing.');
  assert.deepEqual(streaming.activity, ['Read your overview']);

  const done = run([{ type: 'message', message: message(1, 'assistant', 'You are climbing.') }, { type: 'done' }], streaming);
  assert.deepEqual(done.messages.map((entry) => entry.text), ['How am I doing?', 'You are climbing.']);
  assert.equal(done.draft, '');
  assert.equal(done.busy, false);
});

test('proposed changes wait as cards, and resolving moves them into the message', () => {
  const proposed = run([
    { type: 'start' },
    { type: 'message', message: message(1, 'assistant', '', [action('a', 'pending'), action('b', 'pending')]) },
    { type: 'actions', actions: [action('a', 'pending'), action('b', 'pending')] },
    { type: 'done' },
  ]);
  assert.deepEqual(proposed.pending.map((entry) => entry.toolCallId), ['a', 'b']);

  const resolved = run([{ type: 'start' }, { type: 'actions', actions: [action('a', 'applied'), action('b', 'rejected')] }], proposed);
  assert.deepEqual(resolved.pending, []);
  assert.deepEqual(resolved.messages[0].actions.map((entry) => entry.status), ['applied', 'rejected']);
});

test('errors are kept until the next turn starts', () => {
  const failed = run([{ type: 'start' }, { type: 'error', message: 'Invalid API key (HTTP 401)' }, { type: 'done' }]);
  assert.equal(failed.error, 'Invalid API key (HTTP 401)');
  assert.equal(run([{ type: 'start' }], failed).error, null);
});

test('client context uses the phone clock and offset', () => {
  const context = clientContext(new Date(2026, 11, 5, 7, 4));
  assert.equal(context.dateKey, '2026-12-05');
  assert.equal(context.time, '07:04');
  assert.equal(context.utcOffsetMinutes, -new Date(2026, 11, 5, 7, 4).getTimezoneOffset());
});

test('markdown slips render as plain text', () => {
  assert.equal(
    plainText('## Today\n\n**Great** work, *really*.\n- Run: `done`\n* Read: [notes](https://example.com)\n\n\n\nKeep going'),
    'Today\n\nGreat work, really.\n• Run: done\n• Read: notes (https://example.com)\n\nKeep going',
  );
  assert.equal(plainText('5 * 3 = 15 and 2*4'), '5 * 3 = 15 and 2*4');
});

test('cache rate reads as a percentage', () => {
  assert.equal(cacheRateLabel(null), 'No replies yet');
  assert.equal(cacheRateLabel(0.8534), '85% of prompt tokens from cache');
});
