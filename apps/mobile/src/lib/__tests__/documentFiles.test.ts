import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { cacheFileName, uploadFailureMessage, withExtension } from '../documentFiles.ts';

describe('uploadFailureMessage', () => {
  test('explains each limit', () => {
    assert.match(uploadFailureMessage(413), /50 MB/);
    assert.match(uploadFailureMessage(415), /isn’t a real PDF/);
    assert.match(uploadFailureMessage(429), /50 files a day/);
    assert.match(uploadFailureMessage(507), /storage is full/);
    assert.match(uploadFailureMessage(0), /reach the server/);
  });

  test('keeps the server’s quota message for a full account', () => {
    assert.equal(uploadFailureMessage(413, 'Not enough space: 1 GB of 1 GB used'), 'Not enough space: 1 GB of 1 GB used');
    assert.match(uploadFailureMessage(413, 'Request too large'), /over 50 MB/);
  });

  test('falls back to the server’s message, then the status', () => {
    assert.equal(uploadFailureMessage(409, 'You can keep up to 500 documents.'), 'You can keep up to 500 documents.');
    assert.equal(uploadFailureMessage(500), 'The upload failed (500). Try again.');
  });
});

describe('withExtension', () => {
  test('adds the kind’s extension when it is missing', () => {
    assert.equal(withExtension('Report ', 'pdf'), 'Report.pdf');
    assert.equal(withExtension('Budget.XLSX', 'xlsx'), 'Budget.XLSX');
    assert.equal(withExtension('notes.pdf', 'docx'), 'notes.pdf.docx');
  });
});

describe('cacheFileName', () => {
  test('drops path separators and control characters', () => {
    assert.equal(cacheFileName('a/b\\c:d.pdf'), 'a_b_c_d.pdf');
    assert.equal(cacheFileName('..'), 'document');
    assert.equal(cacheFileName('  '), 'document');
  });
});

describe('Android share targets', () => {
  test('advertises every supported type for single and multiple shares', async () => {
    const { getConfig }: typeof import('expo/config') = createRequire(import.meta.url)('expo/config');
    const { DOCUMENT_MIME } = await import('../../../../../packages/core/src/documents.ts');
    const filters = getConfig(process.cwd()).exp.android?.intentFilters ?? [];
    for (const action of ['SEND', 'SEND_MULTIPLE']) {
      const filter = filters.find((item) => item.action === action);
      assert.deepEqual(filter?.category, ['DEFAULT']);
      assert.ok(Array.isArray(filter?.data));
      assert.deepEqual(filter.data.map((entry) => entry.mimeType).sort(), [...Object.values(DOCUMENT_MIME), 'application/octet-stream'].sort());
    }
  });
});
