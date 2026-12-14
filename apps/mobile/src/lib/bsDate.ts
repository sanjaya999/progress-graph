/**
 * Bikram Sambat (BS) to Gregorian (AD) date conversion for Nepali documents in
 * the Vault. Pure TypeScript with no dependencies so it runs under `node --test`.
 *
 * Month lengths for BS 2000–2100 come from `nepali-datetime` (amitgaru2).
 * BS 2000–2086 match Hamro Patro's published calendar month for month; BS 2084+
 * have not yet been officially gazetted by the Nepal Panchanga Nirnayak Bikas
 * Samiti and use standard astronomical projections.
 */

export const BS_MIN_YEAR = 2000;
export const BS_MAX_YEAR = 2100;
/** Without an explicit "BS" suffix, years in this range are treated as BS rather than AD. */
export const BS_AUTO_MIN_YEAR = 2070;
export const BS_AUTO_MAX_YEAR = 2100;

/** Anchor: BS 2000-01-01 = AD 1943-04-14 (UTC midnight). */
const ANCHOR_AD_UTC = Date.UTC(1943, 3, 14);
const DAY_MS = 86_400_000;

/** Days in each month [Baisakh..Chaitra] for BS 2000–2100. */
export const BS_MONTH_DAYS: Readonly<Record<number, readonly number[]>> = {
  2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2062: [31, 31, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
  2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2091: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2092: [30, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2093: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2094: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2095: [31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30],
  2096: [30, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2097: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2098: [31, 31, 32, 31, 31, 31, 29, 30, 29, 30, 29, 31],
  2099: [31, 31, 32, 31, 31, 31, 30, 29, 29, 30, 30, 30],
  2100: [31, 32, 31, 32, 30, 31, 30, 29, 30, 29, 30, 30],
};

/** Cumulative day offsets from BS 2000-01-01 to the start of each supported BS year. */
const YEAR_OFFSETS: Record<number, number> = {};
{
  let total = 0;
  for (let year = BS_MIN_YEAR; year <= BS_MAX_YEAR; year++) {
    YEAR_OFFSETS[year] = total;
    for (const days of BS_MONTH_DAYS[year]) total += days;
  }
}

const BS_MONTH_NAMES: Readonly<Record<string, number>> = {
  baisakh: 1,
  baishakh: 1,
  baisakha: 1,
  jestha: 2,
  jeth: 2,
  jyestha: 2,
  ashadh: 3,
  ashad: 3,
  ashar: 3,
  asar: 3,
  asadha: 3,
  shrawan: 4,
  shravan: 4,
  srawan: 4,
  saun: 4,
  bhadra: 5,
  bhadau: 5,
  bhado: 5,
  ashwin: 6,
  aswin: 6,
  asoj: 6,
  ashoj: 6,
  kartik: 7,
  kartika: 7,
  kattik: 7,
  mangsir: 8,
  mangshir: 8,
  marg: 8,
  marga: 8,
  poush: 9,
  paush: 9,
  push: 9,
  pus: 9,
  magh: 10,
  magha: 10,
  falgun: 11,
  phalgun: 11,
  fagun: 11,
  chaitra: 12,
  chait: 12,
};

export interface ParsedBsDate {
  year: number;
  month: number;
  day: number;
  /** Exact Gregorian date as local midnight. */
  date: Date;
  /** True when the input carried an explicit "BS" suffix. */
  explicit: boolean;
}

export function bsDaysInMonth(year: number, month: number): number | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return BS_MONTH_DAYS[year]?.[month - 1] ?? null;
}

/** Converts a valid BS date (2000–2100) to the exact Gregorian date at local midnight. */
export function bsToAd(year: number, month: number, day: number): Date | null {
  const maxDay = bsDaysInMonth(year, month);
  if (maxDay === null || !Number.isInteger(day) || day < 1 || day > maxDay) return null;
  const months = BS_MONTH_DAYS[year];
  let days = YEAR_OFFSETS[year] + (day - 1);
  for (let i = 0; i < month - 1; i++) days += months[i];
  const utc = new Date(ANCHOR_AD_UTC + days * DAY_MS);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

const BS_SUFFIX = /^(.*\d)\s*b\.?s\.?$/i;

/** True when the text ends with an explicit BS marker like "BS" or "B.S." after a digit. */
export function hasBsSuffix(text: string): boolean {
  return BS_SUFFIX.test(text.trim());
}

/** True when a bare numeric year should be read as Bikram Sambat instead of AD. */
export function isImplicitBsYear(year: number): boolean {
  return Number.isInteger(year) && year >= BS_AUTO_MIN_YEAR && year <= BS_AUTO_MAX_YEAR;
}

/**
 * Parses a Bikram Sambat date string:
 * - explicit BS suffix: `2082-05-10 BS`, `2082/05/10 BS`, `10/05/2082 B.S.`, `10 Bhadra 2082 BS`
 * - Nepali month name: `10 Bhadra 2082`, `Bhadra 10, 2082`
 * - bare numeric form with year 2070–2100: `2082-05-10`, `2082/05/10`, `10/05/2082`
 */
export function parseBsDate(text: string): ParsedBsDate | null {
  const trimmed = text.trim().toLowerCase();
  const suffixMatch = BS_SUFFIX.exec(trimmed);
  const explicit = suffixMatch !== null;
  const body = (suffixMatch ? suffixMatch[1] : trimmed).trim();

  let y: number;
  let m: number;
  let d: number;
  let namedMonth = false;

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(body);
  if (match) {
    [y, m, d] = [+match[1], +match[2], +match[3]];
  } else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(body))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
  } else if ((match = /^(\d{1,2})\s+([a-z]+),?\s+(\d{4})$/.exec(body))) {
    const month = BS_MONTH_NAMES[match[2]];
    if (!month) return null;
    [d, m, y] = [+match[1], month, +match[3]];
    namedMonth = true;
  } else if ((match = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(body))) {
    const month = BS_MONTH_NAMES[match[1]];
    if (!month) return null;
    [m, d, y] = [month, +match[2], +match[3]];
    namedMonth = true;
  } else {
    return null;
  }

  if (!explicit && !namedMonth && !isImplicitBsYear(y)) return null;
  const date = bsToAd(y, m, d);
  return date ? { year: y, month: m, day: d, date, explicit } : null;
}
