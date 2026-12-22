import { parseVaultDate, TEMPLATES } from './vault.ts';
import type { VaultField, VaultKind } from './vault.ts';

const nationalId = [
  'NID', 'NID No', 'NID Number', 'NIN', 'NIN No', 'NIN Number', 'National ID', 'National ID No',
  'National ID Number', 'National Identity No', 'National Identity Number', 'National Identification Number',
  'National ID Card No', 'National ID Card Number', 'National Identity Card Number',
  'राष्ट्रिय परिचय नम्बर', 'राष्ट्रिय परिचय नं', 'राष्ट्रिय परिचयपत्र नम्बर', 'राष्ट्रिय परिचयपत्र नं',
  'परिचय नम्बर', 'परिचय नं', 'रा.प.नं',
];

const labels: Record<string, string[]> = {
  Number: [...nationalId, 'Driving License No', 'Driving Licence No', 'License Number', 'Licence Number',
    'Citizenship Certificate No', 'Citizenship Number', 'Passport Number', 'D.L. No',
    'ना.प्र.नं', 'नागरिकता प्रमाणपत्र नं', 'नागरिकता प्रमाणपत्र नम्बर', 'ID', 'ID No', 'ID Number', 'Passport No', 'Citizenship No', 'License No', 'Licence No', 'DL No', 'PAN', 'नागरिकता नं', 'परिचयपत्र नं'],
  'Full name': ['Name', 'Name in full', 'Holder Name', 'नाम र थर', 'नाम, थर', 'नामथर', 'नाम थर', 'नाम'],
  'Date of birth': ['DOB', 'D.O.B', 'Birth date', 'जन्म मिति', 'जन्ममिति'],
  Issued: ['Date of issue', 'Issue date', 'DOI', 'D.O.I', 'Issued Date', 'जारी भएको मिति', 'जारी मिति'],
  Expires: ['Expiry date', 'Date of expiry', 'Valid until', 'DOE', 'D.O.E', 'Date of Expiration', 'Valid Till', 'Valid Upto', 'म्याद समाप्त मिति'],
  'Issued by': ['Issuing authority', 'Authority'],
  Plate: ['Plate No', 'Vehicle No', 'Registration No', 'सवारी नं'],
  'Make and model': ['Model'],
  Phone: ['Tel', 'Mobile', 'Phone No', 'फोन'],
  Name: ['Full name', 'नाम'],
  'Blood group': ['Blood type', 'रक्त समूह'],
};

function valid(label: string, value: string) {
  if (['Date of birth', 'Issued', 'Expires', 'Registration expires', 'Insurance expires'].includes(label)) {
    return !!parseVaultDate(value);
  }
  if (/phone/i.test(label)) return /^\+?[\d ()-]+$/.test(value) && value.replace(/\D/g, '').length >= 7;
  if (label === 'Name' || label === 'Full name') return /^[\p{L}\p{M} .’'-]{2,100}$/u.test(value);
  if (label === 'Number') return /\d/.test(value) && /^[\p{L}\p{M}\d ./-]{3,40}$/u.test(value);
  if (label === 'Blood group') return /^(A|B|AB|O)[+-]$/i.test(value);
  if (label === 'Year') return /^\d{4}$/.test(value);
  return value.length > 1 && value.length <= 160;
}

export function scanLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

const normalized = (s: string) => s.toLowerCase().replace(/[.\s,]+/g, '');

const nidKeys = new Set(nationalId.map(normalized));

function candidates(kind: VaultKind, text: string) {
  const lines = scanLines(text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966)));

  const keys = new Map<string, string>();
  for (const label of TEMPLATES[kind].fields) {
    for (const key of [label, ...(labels[label] ?? [])]) keys.set(normalized(key), label);
  }
  const match = (line: string) => {
    // Prefer "Date of issue" over a shorter prefix. A bare label may have its value below.
    for (let n = Math.min(line.length, 48); n > 0; n--) {
      if (n < line.length && !/[\s.#:：।|=–—/(-]/.test(line[n])) continue;
      const key = normalized(line.slice(0, n));
      const label = keys.get(key);
      if (label) return { label, nid: nidKeys.has(key), rest: line.slice(n).replace(/^[.\s#:：।|=–—-]+/, '') };
    }
    return null;
  };
  const values: VaultField[] = [];
  const ids: VaultField[] = [];
  let sawNid = false;
  for (const [i, line] of lines.entries()) {
    let part = line.replace(/^\d{1,2}[.)]\s+/, '').replace(/[‐‑–—]/g, '-');
    while (part) {
      const found = match(part);
      if (!found) break;
      const { label } = found;
      let value = found.rest;
      const translation = match(value.replace(/^[/(]\s*/, '').replace(/\)\s*[:：]/, ':'));
      const nid = found.nid || !!translation?.nid;
      if (nid && !/^National ID Card$/i.test(line)) sawNid = true;
      if (translation?.label === label) value = translation.rest;
      part = '';
      for (const gap of value.matchAll(/\s+|[|;]/g)) {
        const next = value.slice(gap.index + gap[0].length).trimStart();
        if (match(next)) {
          part = next;
          value = value.slice(0, gap.index).trim();
          break;
        }
      }
      if (!value && !part && lines[i + 1] && !match(lines[i + 1])) value = lines[i + 1];
      if (!value || /[:：]/.test(value) || !valid(label, value)) continue;
      if (nid) {
        if (/^[0-9 -]+$/.test(value) && value.replace(/\D/g, '').length >= 3) ids.push({ label, value });
      } else {
        values.push({ label, value });
      }
    }
  }
  // A citizenship number may be printed on a national ID as a secondary reference.
  return sawNid ? [...ids, ...values.filter(({ label }) => label !== 'Number')] : values;
}

export function scanReview(kind: VaultKind, ocr: string, smart = '') {
  const original = scanLines(ocr);
  const generated = scanLines(smart);
  const fields: VaultField[] = [];
  const conflicts: string[] = [];
  if (kind === 'other') {
    const lines = original.length ? original : generated;
    if (lines.length) fields.push({ label: 'Details', value: lines.join('\n') });
  } else {
    // Parse independently so a trailing label never consumes the other reader's first line.
    const readings = [...candidates(kind, ocr), ...candidates(kind, smart)];
    for (const label of TEMPLATES[kind].fields) {
      const matches = readings.filter((field) => field.label === label);
      const unique = new Set(matches.map(({ value }) => label === 'Number'
        ? value.replace(/[ -]/g, '') : value.normalize().toLowerCase()));
      if (unique.size === 1) fields.push(matches[0]);
      if (unique.size > 1) conflicts.push(label);
    }
  }
  return { original, generated, fields, conflicts };
}

export function vaultSuggestions(kind: VaultKind, text: string): VaultField[] {
  return scanReview(kind, text).fields;
}
