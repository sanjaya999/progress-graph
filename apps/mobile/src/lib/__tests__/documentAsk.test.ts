import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseViewerMessage, sameAskSource } from '../documentAsk.ts';

test('reads an Ask AI request from the viewer, cut to the ask endpoint limits', () => {
  const message = parseViewerMessage(JSON.stringify({
    type: 'askAi',
    passage: 'p'.repeat(2500),
    context: 'Page text',
    pageLabel: 'Page 1 of 51',
    documentName: 'IELTS Complete Course.pdf',
  }));
  assert.equal(message?.type, 'askAi');
  const source = message?.type === 'askAi' ? message.source : null;
  assert.equal(source?.passage?.length, 2000);
  assert.equal(source?.context, 'Page text');
  assert.equal(source?.pageLabel, 'Page 1 of 51');
  assert.equal(source?.documentName, 'IELTS Complete Course.pdf');
});

test('reads the selected text, and a cleared selection as null', () => {
  assert.deepEqual(parseViewerMessage(JSON.stringify({
    type: 'selection',
    passage: 'A selected line',
    context: 'Page text',
    pageLabel: 'Page 3',
    documentName: 'Notes.pdf',
  })), {
    type: 'selection',
    source: { passage: 'A selected line', context: 'Page text', pageLabel: 'Page 3', documentName: 'Notes.pdf' },
  });
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'selection', passage: '' })), { type: 'selection', source: null });
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'selection', passage: '   ' })), { type: 'selection', source: null });
});

test('reads the shown signal and ignores unknown or malformed data', () => {
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'shown' })), { type: 'shown' });
  assert.equal(parseViewerMessage(JSON.stringify({ type: 'other' })), null);
  assert.equal(parseViewerMessage('not json'), null);
  assert.equal(parseViewerMessage('null'), null);
});

test('treats blank or wrong-typed fields as absent', () => {
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'askAi', passage: '  ', context: 42 })), {
    type: 'askAi',
    source: { passage: undefined, context: '', pageLabel: undefined, documentName: undefined },
  });
});

test('the same passage on the same page keeps its chat', () => {
  const page = { context: 'Text', pageLabel: 'Page 2' };
  assert.ok(sameAskSource(page, { ...page, documentName: 'Other name' }));
  assert.ok(!sameAskSource(page, { ...page, passage: 'A line' }));
});
