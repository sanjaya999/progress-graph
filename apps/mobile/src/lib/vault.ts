/**
 * The Vault's records and everything done to them that needs no device:
 * templates, search, expiry, the text that is copied and the page that becomes a PDF.
 * Storage and encryption live in src/features/vault/store.ts.
 */

import { hasBsSuffix, isImplicitBsYear, parseBsDate } from './bsDate.ts';

export type VaultKind = 'id' | 'vehicle' | 'contact' | 'medical' | 'other';

export interface VaultField {
  label: string;
  value: string;
}

export interface VaultItem {
  id: string;
  kind: VaultKind;
  title: string;
  fields: VaultField[];
  /** Ids of encrypted photos, front first. */
  photos: string[];
  createdAt: number;
  updatedAt: number;
}

export interface VaultData {
  version: 1;
  items: VaultItem[];
  /** Default watermark for exports. */
  watermark: string;
}

export const EMPTY_VAULT: VaultData = { version: 1, items: [], watermark: '' };

export function hasVaultPhoto(items: readonly VaultItem[], id: unknown): id is string {
  return typeof id === 'string' && items.some((item) => item.photos.includes(id));
}

export const MAX_PHOTOS = 4;

interface Template {
  label: string;
  plural: string;
  /** Suggested titles, the first used as the placeholder. */
  titles: string[];
  fields: string[];
}

export const KINDS: VaultKind[] = ['id', 'vehicle', 'contact', 'medical', 'other'];

export const TEMPLATES: Record<VaultKind, Template> = {
  id: {
    label: 'ID',
    plural: 'IDs',
    titles: ['Driving license', 'Passport', 'Citizenship', 'National ID', 'PAN card'],
    fields: ['Number', 'Full name', 'Date of birth', 'Issued', 'Expires', 'Issued by'],
  },
  vehicle: {
    label: 'Vehicle',
    plural: 'Vehicles',
    titles: ['Bike', 'Car', 'Scooter'],
    fields: ['Plate', 'Make and model', 'Year', 'Chassis no.', 'Engine no.', 'Registration expires', 'Insurance policy', 'Insurance expires'],
  },
  contact: {
    label: 'Emergency contact',
    plural: 'Emergency contacts',
    titles: ['Mom', 'Dad', 'Partner', 'Friend'],
    fields: ['Name', 'Relation', 'Phone', 'Other phone', 'Address'],
  },
  medical: {
    label: 'Medical',
    plural: 'Medical',
    titles: ['Medical info', 'Health insurance'],
    fields: ['Blood group', 'Allergies', 'Conditions', 'Medicines', 'Doctor', 'Doctor phone'],
  },
  other: {
    label: 'Other',
    plural: 'Other',
    titles: ['Note'],
    fields: ['Details'],
  },
};

/** A new item's fields: its template's labels, empty. */
export function blankFields(kind: VaultKind): VaultField[] {
  return TEMPLATES[kind].fields.map((label) => ({ label, value: '' }));
}

/** Fields worth keeping: a value, and a label (an empty label falls back to "Details"). */
export function cleanFields(fields: VaultField[]): VaultField[] {
  return fields
    .map((field) => ({ label: field.label.trim() || 'Details', value: field.value.trim() }))
    .filter((field) => field.value !== '');
}

const PRIMARY: Record<VaultKind, string[]> = {
  id: ['Number'],
  vehicle: ['Plate'],
  contact: ['Phone', 'Name'],
  medical: ['Blood group'],
  other: [],
};

/** The one line under the title in the list: the number, plate or phone. */
export function subtitle(item: VaultItem): string {
  for (const label of PRIMARY[item.kind]) {
    const field = item.fields.find((f) => f.label === label && f.value);
    if (field) return field.value;
  }
  return item.fields.find((f) => f.value)?.value ?? '';
}

export function search(items: VaultItem[], query: string): VaultItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((item) => {
    const text = [item.title, TEMPLATES[item.kind].label, ...item.fields.flatMap((f) => [f.label, f.value])]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Items grouped by kind in KINDS order, each sorted by title. */
export function groups(items: VaultItem[]): Array<{ kind: VaultKind; items: VaultItem[] }> {
  return KINDS.map((kind) => ({
    kind,
    items: items.filter((item) => item.kind === kind).sort((a, b) => a.title.localeCompare(b.title)),
  })).filter((group) => group.items.length > 0);
}

/** Labels holding an expiry date, such as "Expires" or "Insurance expires". */
export const isExpiryLabel = (label: string) => /expir|valid until|renew/i.test(label);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export interface ParsedDate {
  date: Date;
  calendar: 'ad' | 'bs';
}

/**
 * A date typed into a field, as local midnight. Accepts AD forms (2027-03-14,
 * 14/03/2027, 14-03-2027, 14.03.2027, 14 Mar 2027, Mar 14 2027; day-first for
 * numeric forms) and Bikram Sambat dates — either with an explicit "BS" suffix
 * (e.g. `2082-05-10 BS`, `2082/05/10 BS`) or any numeric date with year
 * 2070–2100.
 */
export function parseVaultDate(text: string): ParsedDate | null {
  const bs = parseBsDate(text);
  if (bs) return { date: bs.date, calendar: 'bs' };
  if (hasBsSuffix(text)) return null;

  const s = text.trim().toLowerCase();
  let y: number;
  let m: number;
  let d: number;
  let numeric = false;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (match) {
    [y, m, d] = [+match[1], +match[2], +match[3]];
    numeric = true;
  } else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
    numeric = true;
  } else if ((match = /^(\d{1,2})\s+([a-z]{3})[a-z]*,?\s+(\d{4})$/.exec(s))) {
    [d, m, y] = [+match[1], MONTHS.indexOf(match[2]) + 1, +match[3]];
  } else if ((match = /^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/.exec(s))) {
    [m, d, y] = [MONTHS.indexOf(match[1]) + 1, +match[2], +match[3]];
  } else return null;
  // Numeric years 2070–2100 belong to BS; an invalid BS day must not silently fall back to AD.
  if (numeric && isImplicitBsYear(y)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 ? { date, calendar: 'ad' } : null;
}

/** Same as `parseVaultDate`, returning just the local-midnight Gregorian Date. */
export function parseDate(text: string): Date | null {
  return parseVaultDate(text)?.date ?? null;
}

/** Compact AD suffix shown beside a BS value: ` · 26 Aug 2025` (adding ` BS` when omitted). */
export function bsAdSuffix(value: string, date: Date): string {
  return hasBsSuffix(value) ? ` · ${shortDate(date)}` : ` BS · ${shortDate(date)}`;
}

/** Compact BS + AD display, e.g. `2082-05-10 BS · 26 Aug 2025`. */
export function formatBsField(value: string, date: Date): string {
  return `${value.trim()}${bsAdSuffix(value, date)}`;
}

export interface Expiry {
  item: VaultItem;
  label: string;
  date: Date;
  /** Whole days from today; negative once past. */
  days: number;
  calendar: 'ad' | 'bs';
  value: string;
}

/** Days before an expiry that the list starts pointing it out. */
export const EXPIRY_SOON_DAYS = 60;

const DAY_MS = 86_400_000;

export function expiries(items: VaultItem[], now: Date): Expiry[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const list: Expiry[] = [];
  for (const item of items) {
    for (const field of item.fields) {
      if (!isExpiryLabel(field.label)) continue;
      const parsed = parseVaultDate(field.value);
      if (parsed) {
        list.push({
          item,
          label: field.label,
          date: parsed.date,
          days: Math.round((parsed.date.getTime() - today.getTime()) / DAY_MS),
          calendar: parsed.calendar,
          value: field.value,
        });
      }
    }
  }
  return list.sort((a, b) => a.days - b.days);
}

/** Expiries in the next EXPIRY_SOON_DAYS days, and those already past. */
export const dueSoon = (items: VaultItem[], now: Date) => expiries(items, now).filter((e) => e.days <= EXPIRY_SOON_DAYS);

export function expiryText(days: number): string {
  if (days < 0) return days === -1 ? 'Expired yesterday' : `Expired ${-days} days ago`;
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `Expires in ${days} days`;
}

/** The text "Copy all" puts on the clipboard. */
export function copyText(item: VaultItem): string {
  return [item.title, ...item.fields.filter((f) => f.value).map((f) => `${f.label}: ${f.value}`)].join('\n');
}

export const isPhoneLabel = (label: string) => /phone|mobile|contact no/i.test(label);

/** "14 Dec 2026" */
export function shortDate(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()].replace(/^./, (c) => c.toUpperCase())} ${date.getFullYear()}`;
}

/** The watermark printed on a PDF: the saved text, else "Copy", always with the day it was shared. */
export function watermarkText(saved: string, now: Date): string {
  return `${saved.trim() || 'Copy'} · ${shortDate(now)}`;
}

/** "Driving license" → "Driving license.pdf", without characters a file name cannot hold. */
export function pdfName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|#%\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `${base || 'Vault'}.pdf`;
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface PdfItem {
  item: VaultItem;
  /** Photos as data URIs, in the item's order. */
  photos: string[];
}

/** Individual documents share only their photos. Emergency summaries retain their fields. */
export function pdfHtml(entries: PdfItem[], watermark: string | null, emergency = false): string {
  const mark = watermark ? escape(watermark) : '';
  const tile = mark ? '<div class="mark">' + Array.from({ length: 28 }, () => `<span>${mark}</span>`).join('') + '</div>' : '';
  const pages = entries
    .map(({ item, photos }) => {
      if (photos.length && !emergency) {
        return photos.map((src) =>
          `<section class="document">${tile}<img src="${escape(src)}" /></section>`
        ).join('');
      }
      const rows = item.fields
        .filter((f) => f.value)
        .map((f) => `<tr><th>${escape(f.label)}</th><td>${escape(f.value)}</td></tr>`)
        .join('');
      const images = photos.map((src) => `<img src="${src}" />`).join('');
      return `<section>
  ${tile}
  <p class="kind">${escape(TEMPLATES[item.kind].label)}</p>
  <h1>${escape(item.title)}</h1>
  ${rows ? `<table>${rows}</table>` : ''}
  ${images ? `<div class="photos">${images}</div>` : ''}
  ${mark ? `<footer>${mark}</footer>` : ''}
</section>`;
    })
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #222; }
section { position: relative; width: 210mm; height: 296mm; padding: 22mm 20mm; overflow: hidden; page-break-after: always; }
section.document { width: 100%; height: 295mm; padding: 10mm; break-inside: avoid; }
.document img { display: block; width: 100%; height: 100%; object-fit: contain; object-position: center; }
section:last-child { page-break-after: auto; }
.mark { position: absolute; top: -40mm; right: -40mm; bottom: -40mm; left: -40mm; display: flex; flex-wrap: wrap; gap: 26mm 18mm; align-content: center; justify-content: center; transform: rotate(-30deg); pointer-events: none; z-index: 2; }
.mark span { font-size: 15pt; font-weight: 600; color: rgba(0, 0, 0, 0.09); white-space: nowrap; }
.kind { margin: 0 0 2mm; font-size: 9pt; letter-spacing: 0.08em; text-transform: uppercase; color: #717171; }
h1 { margin: 0 0 9mm; font-size: 22pt; font-weight: 700; letter-spacing: -0.02em; }
table { width: 100%; border-collapse: collapse; font-size: 11.5pt; }
th, td { padding: 3.2mm 0; border-bottom: 1px solid #EBEBEB; text-align: left; vertical-align: top; }
th { width: 38%; font-weight: 500; color: #717171; padding-right: 6mm; }
td { font-weight: 600; font-variant-numeric: tabular-nums; word-break: break-word; }
.photos { margin-top: 9mm; display: flex; flex-wrap: wrap; gap: 6mm; }
.photos img { max-width: 100%; max-height: 105mm; border-radius: 3mm; border: 1px solid #EBEBEB; }
footer { position: absolute; left: 20mm; right: 20mm; bottom: 12mm; font-size: 8.5pt; color: #717171; }
</style></head><body>${pages}</body></html>`;
}

/** Parses stored JSON into VaultData, dropping anything malformed instead of failing the whole vault. */
export function parseVault(raw: unknown): VaultData {
  if (!raw || typeof raw !== 'object') return EMPTY_VAULT;
  const data = raw as Partial<VaultData>;
  const items = Array.isArray(data.items)
    ? data.items.filter(
        (item): item is VaultItem =>
          !!item &&
          typeof item.id === 'string' &&
          KINDS.includes(item.kind) &&
          typeof item.title === 'string' &&
          Array.isArray(item.fields) &&
          Array.isArray(item.photos),
      )
    : [];
  return { version: 1, items, watermark: typeof data.watermark === 'string' ? data.watermark : '' };
}

export type CameraFrame = 'card' | 'page' | 'full';

/** A rectangle as fractions of the camera view or photo, which share one 3:4 portrait shape. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The camera's 3:4 portrait view, height over width. */
const VIEW_TALL = 4 / 3;

/** Where the guide sits: an ID card (85.6 × 54 mm) or an A4 page, centred. Null for the whole photo. */
export function frameRect(frame: CameraFrame): Rect | null {
  if (frame === 'full') return null;
  const w = frame === 'card' ? 0.88 : 0.78;
  const h = (frame === 'card' ? w / 1.586 : w * 1.414) / VIEW_TALL;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** The guide plus a margin, so a card held a little off still fits; kept inside the photo. */
export function cropRect(frame: Rect, margin = 0.03): Rect {
  const x = Math.max(0, frame.x - margin);
  const y = Math.max(0, frame.y - margin);
  return { x, y, w: Math.min(1, frame.x + frame.w + margin) - x, h: Math.min(1, frame.y + frame.h + margin) - y };
}

/**
 * The 4:3 capture size closest to 3000 px on the long side (about 6 MP): sharp enough
 * to read an ID, small enough to decode without running out of memory.
 */
export function cameraSize(sizes: string[]): string | undefined {
  let best: { size: string; score: number } | undefined;
  for (const size of sizes) {
    const match = /^(\d+)x(\d+)$/.exec(size);
    if (!match) continue;
    const long = Math.max(+match[1], +match[2]);
    const short = Math.min(+match[1], +match[2]);
    if (Math.abs(long / short - 4 / 3) > 0.01 || long < 1600) continue;
    const score = Math.abs(long - 3000);
    if (!best || score < best.score) best = { size, score };
  }
  return best?.size;
}
