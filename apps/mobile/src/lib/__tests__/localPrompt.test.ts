import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatPrompt, scanPrompt } from '../localPrompt.ts';

test('local prompts limit history and omit image URLs and unrequested records', () => {
  const history = Array.from({ length: 10 }, (_, seq) => ({
    role: 'user' as const, text: 'message-' + seq, seq, createdAt: '', actions: [], images: [{ url: 'file:///private' }],
  }));
  const prompt = chatPrompt(history, 'What changed?');
  assert.doesNotMatch(prompt, /message-3|private/);
  assert.match(prompt, /message-4/);
  assert.match(prompt, /No app records provided/);
  assert.ok(prompt.endsWith('What changed?'));
});

test('smart scan requests NID and extra labels and skips missing values', () => {
  const prompt = scanPrompt(['Number', 'Full name']);
  assert.match(prompt, /Number, Full name/);
  assert.match(prompt, /NID/);
  assert.match(prompt, /other fields/);
  assert.match(prompt, /Omit missing/);
});
