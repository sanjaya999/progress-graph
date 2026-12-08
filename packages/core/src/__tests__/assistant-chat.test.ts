import { expect, test } from 'vitest';
import type { AssistantAction, AssistantMessage } from '../assistant';
import { cacheRateLabel, chatBlocks, chatReducer, chatSpans, clientContext, EMPTY_CHAT, NdjsonParser, plainText } from '../assistant-chat';
import type { ChatEvent, ChatState } from '../assistant-chat';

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
  expect(events).toEqual([{ type: 'delta', text: 'Hi' }, { type: 'done' }]);
});

test('a streamed turn shows the draft, read captions, then the stored reply', () => {
  const streaming = run([
    { type: 'start' },
    { type: 'user', message: message(0, 'user', 'How am I doing?') },
    { type: 'tool', name: 'get_overview', summary: 'Read your overview' },
    { type: 'delta', text: 'You are ' },
    { type: 'delta', text: 'climbing.' },
  ]);
  expect(streaming.busy).toBe(true);
  expect(streaming.draft).toBe('You are climbing.');
  expect(streaming.activity).toEqual(['Read your overview']);

  const done = run([{ type: 'message', message: message(1, 'assistant', 'You are climbing.') }, { type: 'done' }], streaming);
  expect(done.messages.map((entry) => entry.text)).toEqual(['How am I doing?', 'You are climbing.']);
  expect(done.draft).toBe('');
  expect(done.busy).toBe(false);
});

test('proposed changes wait as cards, and resolving moves them into the message', () => {
  const proposed = run([
    { type: 'start' },
    { type: 'message', message: message(1, 'assistant', '', [action('a', 'pending'), action('b', 'pending')]) },
    { type: 'actions', actions: [action('a', 'pending'), action('b', 'pending')] },
    { type: 'done' },
  ]);
  expect(proposed.pending.map((entry) => entry.toolCallId)).toEqual(['a', 'b']);

  const resolved = run([{ type: 'start' }, { type: 'actions', actions: [action('a', 'applied'), action('b', 'rejected')] }], proposed);
  expect(resolved.pending).toEqual([]);
  expect(resolved.messages[0].actions.map((entry) => entry.status)).toEqual(['applied', 'rejected']);
});

test('errors are kept until the next turn starts', () => {
  const failed = run([{ type: 'start' }, { type: 'error', message: 'Invalid API key (HTTP 401)' }, { type: 'done' }]);
  expect(failed.error).toBe('Invalid API key (HTTP 401)');
  expect(run([{ type: 'start' }], failed).error).toBe(null);
});

test('client context uses the phone clock and offset', () => {
  const context = clientContext(new Date(2026, 11, 5, 7, 4));
  expect(context.dateKey).toBe('2026-12-05');
  expect(context.time).toBe('07:04');
  expect(context.utcOffsetMinutes).toBe(-new Date(2026, 11, 5, 7, 4).getTimezoneOffset());
});

test('markdown slips render as plain text', () => {
  expect(
    plainText('## Today\n\n**Great** work, *really*.\n- Run: `done`\n* Read: [notes](https://example.com)\n\n\n\nKeep going'),
  ).toBe(
    'Today\n\nGreat work, really.\n• Run: done\n• Read: notes (https://example.com)\n\nKeep going',
  );
  expect(plainText('5 * 3 = 15 and 2*4')).toBe('5 * 3 = 15 and 2*4');
});

test('cache rate reads as a percentage', () => {
  expect(cacheRateLabel(null)).toBe('No replies yet');
  expect(cacheRateLabel(0.8534)).toBe('85% of prompt tokens from cache');
});

test('the person\'s message shows at once and the stored copy replaces it', () => {
  const sent = run([{ type: 'local', text: 'How am I doing?', at: '2026-12-05T09:30:00.000Z' }, { type: 'start' }]);
  expect(sent.messages).toEqual([{ ...message(-1, 'user', 'How am I doing?'), createdAt: '2026-12-05T09:30:00.000Z' }]);
  const stored = run([{ type: 'user', message: message(4, 'user', 'How am I doing?') }], sent);
  expect(stored.messages.map((m) => m.seq)).toEqual([4]);
});

test('a failed send keeps the local message on screen with the error', () => {
  const state = run([{ type: 'local', text: 'Hi', at: 'now' }, { type: 'start' }, { type: 'failed', message: 'Offline' }, { type: 'done' }]);
  expect(state.messages.map((m) => m.text)).toEqual(['Hi']);
  expect(state.error).toBe('Offline');
});

test('replies split into paragraphs, lists and headings with inline styles', () => {
  const blocks = chatBlocks('## This week\nMomentum is **75**,\nup from 70.\n\n- Speaking: *done*\n  - weight `10`\n2. Writing [notes](https://x.example)\n\n```\nraw *text*\n```');
  expect(blocks).toEqual([
    { type: 'heading', spans: [{ text: 'This week' }] },
    { type: 'paragraph', spans: [{ text: 'Momentum is ' }, { text: '75', bold: true }, { text: ', up from 70.' }] },
    { type: 'bullet', depth: 0, spans: [{ text: 'Speaking: ' }, { text: 'done', italic: true }] },
    { type: 'bullet', depth: 1, spans: [{ text: 'weight ' }, { text: '10', code: true }] },
    { type: 'ordered', depth: 0, marker: '2.', spans: [{ text: 'Writing ' }, { text: 'notes' }] },
    { type: 'code', text: 'raw *text*' },
  ]);
});

test('plain replies stay one paragraph, and literal stars in math are kept', () => {
  expect(chatBlocks('You logged 3 * 500 ml today.')).toEqual([{ type: 'paragraph', spans: [{ text: 'You logged 3 * 500 ml today.' }] }]);
  expect(chatSpans('a ** b')).toEqual([{ text: 'a ** b' }]);
});

test('while streaming, a half-written bold mark is hidden until it closes', () => {
  expect(chatBlocks('Your index is **7', { streaming: true })).toEqual([{ type: 'paragraph', spans: [{ text: 'Your index is 7' }] }]);
  expect(chatBlocks('Your index is **75**', { streaming: true })[0]).toEqual({ type: 'paragraph', spans: [{ text: 'Your index is ' }, { text: '75', bold: true }] });
});

test('stopping keeps the words that already streamed, and the next send keeps them too', () => {
  const stopped = run([{ type: 'local', text: 'Hi', at: 'a' }, { type: 'start' }, { type: 'delta', text: 'Hello the' }, { type: 'stopped', at: 'b' }, { type: 'done' }]);
  expect(stopped.messages.map((m) => [m.role, m.text])).toEqual([['user', 'Hi'], ['assistant', 'Hello the']]);
  const next = run([{ type: 'local', text: 'Again', at: 'c' }, { type: 'user', message: message(7, 'user', 'Again') }], stopped);
  expect(next.messages.map((m) => [m.role, m.text])).toEqual([['user', 'Hi'], ['assistant', 'Hello the'], ['user', 'Again']]);
});

test('a photo message shows its local photos at once and keeps them when the stored copy arrives', () => {
  const photo = { url: 'file:///cache/meal.jpg' };
  const sent = run([{ type: 'local', text: '', at: 'a', images: [photo] }, { type: 'start' }]);
  expect(sent.messages).toEqual([{ seq: -1, role: 'user', text: '', createdAt: 'a', actions: [], images: [photo] }]);

  const server = { ...message(3, 'user', ''), images: [{ url: '/api/assistant/conversations/c1/images/3/0' }] };
  const stored = run([{ type: 'user', message: server }], sent);
  expect(stored.messages).toEqual([{ ...server, images: [photo] }]);
});

test('a stored message only replaces the local one with the same text and photo count', () => {
  const sent = run([
    { type: 'local', text: 'Lunch', at: 'a', images: [{ url: 'file:///one.jpg' }, { url: 'file:///two.jpg' }] },
    { type: 'local', text: 'Lunch', at: 'b' },
  ]);
  const stored = run([{ type: 'user', message: message(5, 'user', 'Lunch') }], sent);
  expect(stored.messages.map((m) => [m.seq, m.images?.length ?? 0])).toEqual([[-1, 2], [5, 0]]);
});
