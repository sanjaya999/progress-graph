import { parseVaultDate, TEMPLATES } from './vault.ts';
import type { VaultField, VaultKind } from './vault.ts';

const labels: Record<string, string[]> = {
  Number: ['Driving License No', 'Driving Licence No', 'License Number', 'Licence Number',
    'Citizenship Certificate No', 'Citizenship Number', 'Passport Number', 'National ID No', 'NIN', 'D.L. No',
    'ना.प्र.नं', 'नागरिकता प्रमाणपत्र नं', 'नागरिकता प्रमाणपत्र नम्बर', 'राष्ट्रिय परिचय नम्बर', 'ID No', 'ID Number', 'Passport No', 'Citizenship No', 'License No', 'Licence No', 'DL No', 'PAN', 'नागरिकता नं', 'परिचयपत्र नं'],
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

/** Match labels independently of punctuation, preserving original values for review. */
export function vaultSuggestions(kind: VaultKind, text: string): VaultField[] {
  const lines = scanLines(text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966)));
  if (kind === 'other') return lines.length ? [{ label: 'Details', value: lines.join('\n') }] : [];
  const keys = new Map<string, string>();
  for (const label of TEMPLATES[kind].fields) {
    for (const key of [label, ...(labels[label] ?? [])]) keys.set(normalized(key), label);
  }
  const match = (line: string) => {
    // Prefer "Date of issue" over a shorter prefix. A bare label may have its value below.
    for (let n = Math.min(line.length, 48); n > 0; n--) {
      if (n < line.length && !/[\s.:：।|=–—-]/.test(line[n])) continue;
      const label = keys.get(normalized(line.slice(0, n)));
      if (label) return { label, rest: line.slice(n).replace(/^[.\s:：।|=–—-]+/, '') };
    }
    return null;
  };
  const values = new Map<string, Set<string>>();
  for (const [i, line] of lines.entries()) {
    let part = line.replace(/^\d{1,2}[.)]\s+/, '');
    while (part) {
      const found = match(part);
      if (!found) break;
      const { label } = found;
      let value = found.rest;
      const translation = match(value.replace(/^[/(]\s*/, '').replace(/\)\s*[:：]/, ':'));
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
      const group = values.get(label) ?? new Set<string>();
      group.add(value);
      values.set(label, group);
    }
  }
  return TEMPLATES[kind].fields.flatMap((label) => {
    const group = values.get(label);
    return group?.size === 1 ? [{ label, value: [...group][0] }] : [];
  });
}
