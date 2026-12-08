import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseAskMessage, sameAskSource } from '../documentAsk.ts';

test('reads an Ask AI request from the viewer, cut to the ask endpoint limits', () => {
  const source = parseAskMessage(JSON.stringify({
    type: 'askAi',
    passage: 'p'.repeat(2500),
    context: 'Page text',
    pageLabel: 'Page 1 of 51',
    documentName: 'IELTS Complete Course.pdf',
  }));
  assert.equal(source?.passage?.length, 2000);
  assert.equal(source?.context, 'Page text');
  assert.equal(source?.pageLabel, 'Page 1 of 51');
  assert.equal(source?.documentName, 'IELTS Complete Course.pdf');
});

test('ignores other viewer messages and malformed data', () => {
  assert.equal(parseAskMessage(JSON.stringify({ type: 'shown' })), null);
  assert.equal(parseAskMessage('not json'), null);
  assert.equal(parseAskMessage('null'), null);
});

test('treats blank or wrong-typed fields as absent', () => {
  assert.deepEqual(parseAskMessage(JSON.stringify({ type: 'askAi', passage: '  ', context: 42 })), {
    passage: undefined,
    context: '',
    pageLabel: undefined,
    documentName: undefined,
  });
});

test('the same passage on the same page keeps its chat', () => {
  const page = { context: 'Text', pageLabel: 'Page 2' };
  assert.ok(sameAskSource(page, { ...page, documentName: 'Other name' }));
  assert.ok(!sameAskSource(page, { ...page, passage: 'A line' }));
});
