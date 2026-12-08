import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

import { parseViewerMessage, sameAskSource, viewerCommandScript } from '../documentAsk.ts';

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
    canHighlight: true,
  })), {
    type: 'selection',
    source: { passage: 'A selected line', context: 'Page text', pageLabel: 'Page 3', documentName: 'Notes.pdf' },
    canHighlight: true,
  });
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'selection', passage: '' })), { type: 'selection', source: null, canHighlight: false });
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'selection', passage: '   ' })), { type: 'selection', source: null, canHighlight: false });
});

test('a viewer that never says canHighlight offers no highlight colors', () => {
  const message = parseViewerMessage(JSON.stringify({ type: 'selection', passage: 'Older viewer', context: '' }));
  assert.equal(message?.type === 'selection' && message.canHighlight, false);
});

test('reads the zoom level, and drops a zoom without a number', () => {
  assert.deepEqual(parseViewerMessage(JSON.stringify({ type: 'zoom', percent: 124.9, canZoomIn: true, canZoomOut: 'yes' })), {
    type: 'zoom',
    zoom: { percent: 125, canZoomIn: true, canZoomOut: false },
  });
  assert.equal(parseViewerMessage(JSON.stringify({ type: 'zoom' })), null);
  assert.equal(parseViewerMessage(JSON.stringify({ type: 'zoom', percent: '100' })), null);
});

test('hands commands to the viewer bridge, quoting the passage safely', () => {
  const calls: unknown[] = [];
  const window: { __pgViewer?: (command: unknown) => void } = { __pgViewer: (command) => calls.push({ ...(command as object) }) };
  const run = (script: string) => runInNewContext(script, { window });
  const passage = 'He said "stop"; then `left`\n</script>';
  assert.equal(run(viewerCommandScript({ type: 'highlight', color: 'green', passage })), true);
  run(viewerCommandScript({ type: 'zoom', step: 'in' }));
  assert.deepEqual(calls, [{ type: 'highlight', color: 'green', passage }, { type: 'zoom', step: 'in' }]);
  delete window.__pgViewer;
  assert.equal(run(viewerCommandScript({ type: 'zoom', step: 'reset' })), true);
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
