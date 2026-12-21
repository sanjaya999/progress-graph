import { parseVaultDate, TEMPLATES } from './vault.ts';
import type { VaultField, VaultKind } from './vault.ts';

const labels: Record<string, string[]> = {
  Number: ['ID No', 'ID Number', 'Passport No', 'Citizenship No', 'License No', 'Licence No', 'DL No', 'PAN', 'नागरिकता नं', 'परिचयपत्र नं'],
  'Full name': ['Name', 'Name in full', 'नाम थर', 'नाम'],
  'Date of birth': ['DOB', 'D.O.B', 'Birth date', 'जन्म मिति', 'जन्ममिति'],
  Issued: ['Date of issue', 'Issue date', 'DOI', 'जारी मिति'],
  Expires: ['Expiry date', 'Date of expiry', 'Valid until', 'DOE', 'म्याद समाप्त मिति'],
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
  if (label === 'Number') return /\d/.test(value) && /^[\p{L}\p{M}\d ./-]{3,40}$/u.test(value);
  if (label === 'Blood group') return /^(A|B|AB|O)[+-]$/i.test(value);
  if (label === 'Year') return /^\d{4}$/.test(value);
  return value.length > 1 && value.length <= 160;
}

/** Require a labelled, unambiguous value. Never guess a field from a bare number. */
export function vaultSuggestions(kind: VaultKind, text: string): VaultField[] {
  const lines = text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (kind === 'other') return lines.length ? [{ label: 'Details', value: lines.join('\n') }] : [];
  const result: VaultField[] = [];
  for (const label of TEMPLATES[kind].fields) {
    const values = new Set<string>();
    const keys = [label, ...(labels[label] ?? [])].sort((a, b) => b.length - a.length);
    for (const line of lines) {
      const key = keys.find((k) => line.toLowerCase().startsWith(k.toLowerCase()) && /^[.:：\s]/.test(line.slice(k.length)));
      if (!key) continue;
      const value = line.slice(key.length).replace(/^[.\s:：-]+/, '').trim();
      if (value && !/[:：]/.test(value) && valid(label, value)) values.add(value);
    }
    if (values.size === 1) result.push({ label, value: [...values][0] });
  }
  return result;
}
