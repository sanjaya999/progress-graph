import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  cleanFields,
  copyText,
  dueSoon,
  expiryText,
  groups,
  parseDate,
  parseVault,
  pdfHtml,
  pdfName,
  search,
  subtitle,
  watermarkText,
} from '../vault.ts';
import type { VaultItem } from '../vault.ts';
import { fromBase64, open, seal, toBase64, utf8Decode, utf8Encode } from '../vaultCrypto.ts';

const item = (patch: Partial<VaultItem>): VaultItem => ({
  id: 'a',
  kind: 'id',
  title: 'Driving license',
  fields: [],
  photos: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

const license = item({
  fields: [
    { label: 'Full name', value: 'Sam Rai' },
    { label: 'Number', value: '01-06-123456' },
    { label: 'Expires', value: '2027-01-20' },
  ],
});
const bike = item({
  id: 'b',
  kind: 'vehicle',
  title: 'Bike',
  fields: [
    { label: 'Plate', value: 'BA 12 PA 3456' },
    { label: 'Insurance expires', value: '01/12/2026' },
  ],
});
const mom = item({ id: 'c', kind: 'contact', title: 'Mom', fields: [{ label: 'Phone', value: '+977 9800000000' }] });

test('the list line is the number, plate or phone', () => {
  assert.equal(subtitle(license), '01-06-123456');
  assert.equal(subtitle(bike), 'BA 12 PA 3456');
  assert.equal(subtitle(mom), '+977 9800000000');
  assert.equal(subtitle(item({ kind: 'other', fields: [{ label: 'Details', value: 'Locker 4' }] })), 'Locker 4');
});

test('search matches every word across title, kind and fields', () => {
  assert.deepEqual(search([license, bike, mom], 'ba 3456').map((i) => i.id), ['b']);
  assert.deepEqual(search([license, bike, mom], 'vehicle').map((i) => i.id), ['b']);
  assert.deepEqual(search([license, bike, mom], '  ').length, 3);
});

test('groups follow the kind order and drop empty kinds', () => {
  assert.deepEqual(groups([mom, bike, license]).map((g) => g.kind), ['id', 'vehicle', 'contact']);
});

test('empty fields are dropped and blank labels named', () => {
  assert.deepEqual(cleanFields([{ label: ' Plate ', value: ' BA 1 ' }, { label: 'Year', value: ' ' }, { label: '', value: 'x' }]), [
    { label: 'Plate', value: 'BA 1' },
    { label: 'Details', value: 'x' },
  ]);
});

test('dates parse in the common written forms, day first', () => {
  const day = (d: Date | null) => d && [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  assert.deepEqual(day(parseDate('2027-03-14')), [2027, 3, 14]);
  assert.deepEqual(day(parseDate('14/03/2027')), [2027, 3, 14]);
  assert.deepEqual(day(parseDate('14.3.2027')), [2027, 3, 14]);
  assert.deepEqual(day(parseDate('14 March 2027')), [2027, 3, 14]);
  assert.deepEqual(day(parseDate('Mar 14, 2027')), [2027, 3, 14]);
  assert.equal(parseDate('31/02/2027'), null);
  assert.equal(parseDate('soon'), null);
});

test('expiries within 60 days come first, past ones included', () => {
  const now = new Date(2026, 11, 14, 15);
  const due = dueSoon([license, bike, mom], now);
  assert.deepEqual(
    due.map((e) => [e.item.id, e.label, e.days]),
    [
      ['b', 'Insurance expires', -13],
      ['a', 'Expires', 37],
    ],
  );
  assert.equal(expiryText(-13), 'Expired 13 days ago');
  assert.equal(expiryText(0), 'Expires today');
  assert.equal(expiryText(37), 'Expires in 37 days');
});

test('copy all puts the title then one field per line', () => {
  assert.equal(copyText(bike), 'Bike\nPlate: BA 12 PA 3456\nInsurance expires: 01/12/2026');
});

test('the PDF escapes values and carries the watermark on every page', () => {
  const html = pdfHtml(
    [
      { item: item({ title: '<b>ID</b>', fields: [{ label: 'Number', value: 'A&B' }] }), photos: ['data:image/jpeg;base64,AA'] },
      { item: mom, photos: [] },
    ],
    watermarkText('For KYC only', new Date(2026, 11, 14)),
  );
  assert.ok(html.includes('&lt;b&gt;ID&lt;/b&gt;'));
  assert.ok(html.includes('<td>A&amp;B</td>'));
  assert.ok(html.includes('<img src="data:image/jpeg;base64,AA" />'));
  assert.equal(html.split('<footer>For KYC only · 14 Dec 2026</footer>').length, 3);
  assert.equal(watermarkText(' ', new Date(2026, 0, 2)), 'Copy · 2 Jan 2026');
});

test('PDF names keep only safe characters', () => {
  assert.equal(pdfName('Bike / Car: "main"'), 'Bike Car main.pdf');
  assert.equal(pdfName('  '), 'Vault.pdf');
});

test('stored data is parsed defensively', () => {
  assert.deepEqual(parseVault(null).items, []);
  const parsed = parseVault({ items: [license, { id: 1 }, { ...bike, kind: 'boat' }], watermark: 'x' });
  assert.deepEqual(parsed.items.map((i) => i.id), ['a']);
  assert.equal(parsed.watermark, 'x');
});

test('sealed data opens with its key and fails with another or when changed', () => {
  const key = new Uint8Array(32).fill(7);
  const nonce = new Uint8Array(24).fill(1);
  const text = 'Nepali नेपाली and emoji 🚗';
  const sealed = seal(key, utf8Encode(text), nonce);
  assert.equal(utf8Decode(open(key, sealed)), text);
  assert.throws(() => open(new Uint8Array(32).fill(8), sealed));
  const tampered = sealed.slice();
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => open(key, tampered));
});

test('base64 round-trips every length and matches Node', () => {
  for (const length of [0, 1, 2, 3, 4, 5, 1000, 9001]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37) % 256);
    const encoded = toBase64(bytes);
    assert.equal(encoded, Buffer.from(bytes).toString('base64'));
    assert.deepEqual(fromBase64(encoded), bytes);
  }
});

test('UTF-8 matches Node for every width', () => {
  const text = 'a é ह 😀';
  assert.deepEqual(utf8Encode(text), new Uint8Array(Buffer.from(text, 'utf8')));
});
