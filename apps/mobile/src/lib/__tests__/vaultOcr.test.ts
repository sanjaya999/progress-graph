import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanLines, vaultSuggestions } from '../vaultOcr.ts';

test('suggests labelled ID values and converts Devanagari digits', () => {
  assert.deepEqual(vaultSuggestions('id', 'License No.: १२-३४५\nFull name: Sam Rai\nDOB 12/04/2000'), [
    { label: 'Number', value: '12-345' },
    { label: 'Full name', value: 'Sam Rai' },
    { label: 'Date of birth', value: '12/04/2000' },
  ]);
});

test('ignores ambiguous, unrelated and invalid values', () => {
  assert.deepEqual(vaultSuggestions('id', 'Name: A B\nName: C D\nExpiry date: 31/02/2020\nPhone: 123456789\n123456'), []);
  assert.deepEqual(vaultSuggestions('contact', 'नाम: सीता\nफोन: ९८००००००००'), [
    { label: 'Name', value: 'सीता' }, { label: 'Phone', value: '9800000000' },
  ]);
});

test('reads split labels, bilingual labels and multiple licence fields on one line', () => {
  assert.deepEqual(vaultSuggestions('id', 'D.L.No. : 01-234\nनाम थर / Full Name: Sam Rai\nD.O.B.\n12/04/2000\nDOI: 01/01/2020  DOE: 01/01/2030'), [
    { label: 'Number', value: '01-234' },
    { label: 'Full name', value: 'Sam Rai' },
    { label: 'Date of birth', value: '12/04/2000' },
    { label: 'Issued', value: '01/01/2020' },
    { label: 'Expires', value: '01/01/2030' },
  ]);
});

test('keeps unlabelled scan lines for manual assignment and avoids assigning adjacent labels', () => {
  const text = 'Name:\nDate of Birth:\n\nABC १२३';
  assert.deepEqual(vaultSuggestions('id', text), []);
  assert.deepEqual(scanLines(text), ['Name:', 'Date of Birth:', 'ABC १२३']);
});
