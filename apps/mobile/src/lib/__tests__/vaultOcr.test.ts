import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanLines, scanReview, vaultSuggestions } from '../vaultOcr.ts';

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

test('matches national ID aliases, grouped digits and bilingual labels before citizenship references', () => {
  for (const label of ['NID No.', 'N.I.N.', 'National Identity Number', 'National ID Number', 'राष्ट्रिय परिचय नं. (NIN)', 'राष्ट्रिय परिचय पत्र नम्बर / NID']) {
    assert.deepEqual(vaultSuggestions('id', 'Citizenship No: 12345\n' + label + ':\n००१-२३४-५६७८'), [
      { label: 'Number', value: '001-234-5678' },
    ], label);
  }
  assert.deepEqual(vaultSuggestions('id', 'NID: 1O345\nCitizenship No: 12345'), []);
});

test('recovers an omitted ID, retains extra lines, and withholds conflicting spellings', () => {
  const review = scanReview('id', 'NID # 0012345678\nName: Sam Rai\nDistrict: Test', 'Full name: Sam Ray');
  assert.deepEqual(review.fields, [{ label: 'Number', value: '0012345678' }]);
  assert.deepEqual(review.conflicts, ['Full name']);
  assert.equal(review.original[2], 'District: Test');
  assert.equal(review.generated[0], 'Full name: Sam Ray');
});

test('compares digits without dropping leading zeros or joining unrelated sources', () => {
  assert.deepEqual(scanReview('id', 'NID: ००१-२३४', 'Number: 001234').fields, [{ label: 'Number', value: '001-234' }]);
  assert.deepEqual(scanReview('id', 'NID: 001234', 'Number: 01234').conflicts, ['Number']);
  assert.deepEqual(scanReview('id', 'NID:', '123456').fields, []);
});
