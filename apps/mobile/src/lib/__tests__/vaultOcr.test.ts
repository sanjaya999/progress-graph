import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vaultSuggestions } from '../vaultOcr.ts';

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
