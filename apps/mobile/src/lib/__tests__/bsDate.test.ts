import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  BS_AUTO_MAX_YEAR,
  BS_AUTO_MIN_YEAR,
  BS_MAX_YEAR,
  BS_MIN_YEAR,
  BS_MONTH_DAYS,
  bsDaysInMonth,
  bsToAd,
  parseBsDate,
} from '../bsDate.ts';
import { bsAdSuffix, dueSoon, formatBsField, parseDate, parseVaultDate } from '../vault.ts';
import type { VaultItem } from '../vault.ts';

const ymd = (d: Date | null) => d && [d.getFullYear(), d.getMonth() + 1, d.getDate()];
const dayNum = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);

describe('BS calendar table integrity', () => {
  test('covers every year from 2000 through 2100 with valid month and year lengths', () => {
    for (let year = BS_MIN_YEAR; year <= BS_MAX_YEAR; year++) {
      const months = BS_MONTH_DAYS[year];
      assert.equal(months?.length, 12, `BS ${year} should have 12 months`);
      let total = 0;
      for (let m = 0; m < 12; m++) {
        assert.ok(months[m] >= 29 && months[m] <= 32, `BS ${year}-${m + 1} has ${months[m]} days`);
        total += months[m];
      }
      assert.ok(total >= 364 && total <= 366, `BS ${year} total days ${total} out of expected range`);
    }
  });

  test('steps forward by exactly one Gregorian day across every day of BS 2070–2100', () => {
    let previous: number | null = null;
    for (let year = BS_AUTO_MIN_YEAR; year <= BS_AUTO_MAX_YEAR; year++) {
      for (let month = 1; month <= 12; month++) {
        const len = bsDaysInMonth(year, month)!;
        for (let day = 1; day <= len; day++) {
          const ad = bsToAd(year, month, day);
          assert.notEqual(ad, null);
          const current = dayNum(ad!);
          if (previous !== null) assert.equal(current - previous, 1, `gap at BS ${year}-${month}-${day}`);
          previous = current;
        }
        assert.equal(bsToAd(year, month, len + 1), null);
      }
    }
  });
});

describe('BS to AD known anchors', () => {
  const anchors: ReadonlyArray<[[number, number, number], [number, number, number], string]> = [
    [[2000, 1, 1], [1943, 4, 14], 'BS 2000 anchor'],
    [[2070, 1, 1], [2013, 4, 14], 'BS 2070 New Year'],
    [[2072, 1, 12], [2015, 4, 25], 'Gorkha earthquake'],
    [[2072, 6, 3], [2015, 9, 20], 'Constitution Day'],
    [[2080, 1, 1], [2023, 4, 14], 'BS 2080 New Year'],
    [[2081, 1, 1], [2024, 4, 13], 'BS 2081 New Year (AD leap year)'],
    [[2082, 1, 1], [2025, 4, 14], 'BS 2082 New Year'],
    [[2082, 5, 10], [2025, 8, 26], 'BS 2082-05-10'],
    [[2083, 1, 1], [2026, 4, 14], 'BS 2083 New Year'],
    [[2083, 8, 28], [2026, 12, 14], 'BS 2083 Mangsir 28'],
    [[2100, 1, 1], [2043, 4, 14], 'BS 2100 New Year'],
    [[2100, 12, 30], [2044, 4, 12], 'Last day of BS 2100'],
  ];

  for (const [[by, bm, bd], expected, note] of anchors) {
    test(`${by}-${String(bm).padStart(2, '0')}-${String(bd).padStart(2, '0')} BS = ${expected.join('-')} AD (${note})`, () => {
      assert.deepEqual(ymd(bsToAd(by, bm, bd)), expected);
    });
  }
});

describe('BS month and year boundaries', () => {
  test('handles 32-day months and transitions cleanly across month ends', () => {
    // BS 2081 Jestha (month 2) has 32 days; Baisakh has 31.
    assert.deepEqual(ymd(bsToAd(2081, 1, 31)), [2024, 5, 13]);
    assert.deepEqual(ymd(bsToAd(2081, 2, 1)), [2024, 5, 14]);
    assert.deepEqual(ymd(bsToAd(2081, 2, 32)), [2024, 6, 14]);
    assert.deepEqual(ymd(bsToAd(2081, 3, 1)), [2024, 6, 15]);
    // BS 2081 Poush (month 9) has 29 days.
    assert.deepEqual(ymd(bsToAd(2081, 9, 29)), [2025, 1, 13]);
    assert.equal(bsToAd(2081, 9, 30), null);
    assert.deepEqual(ymd(bsToAd(2081, 10, 1)), [2025, 1, 14]);
    // BS 2081 Chaitra (month 12) has 31 days; BS 2082 Chaitra has 30 days.
    assert.deepEqual(ymd(bsToAd(2081, 12, 31)), [2025, 4, 13]);
    assert.deepEqual(ymd(bsToAd(2082, 1, 1)), [2025, 4, 14]);
    assert.deepEqual(ymd(bsToAd(2082, 12, 30)), [2026, 4, 13]);
    assert.equal(bsToAd(2082, 12, 31), null);
    assert.deepEqual(ymd(bsToAd(2083, 1, 1)), [2026, 4, 14]);
  });

  test('rejects out-of-range years, months and days', () => {
    assert.equal(bsToAd(1999, 1, 1), null);
    assert.equal(bsToAd(2101, 1, 1), null);
    assert.equal(bsToAd(2082, 0, 1), null);
    assert.equal(bsToAd(2082, 13, 1), null);
    assert.equal(bsToAd(2082, 1, 0), null);
    assert.equal(bsToAd(2082, 2, 32), null);
  });
});

describe('parseBsDate', () => {
  test('parses explicit BS suffix in YYYY-MM-DD and DD/MM/YYYY forms', () => {
    for (const input of ['2082-05-10 BS', '2082/05/10 BS', '2082.05.10 bs', '10/05/2082 BS', '10-05-2082 B.S.', '2082-05-10BS']) {
      const parsed = parseBsDate(input);
      assert.notEqual(parsed, null, input);
      assert.equal(parsed!.explicit, true, input);
      assert.deepEqual(ymd(parsed!.date), [2025, 8, 26], input);
    }
  });

  test('treats bare years 2070–2100 as BS and leaves earlier years alone', () => {
    const auto = parseBsDate('2082-05-10');
    assert.notEqual(auto, null);
    assert.equal(auto!.explicit, false);
    assert.deepEqual(ymd(auto!.date), [2025, 8, 26]);

    assert.deepEqual(ymd(parseBsDate('2070/01/01')?.date ?? null), [2013, 4, 14]);
    assert.deepEqual(ymd(parseBsDate('30/12/2100')?.date ?? null), [2044, 4, 12]);
    assert.equal(parseBsDate('2069-01-01'), null);
    assert.equal(parseBsDate('2026-12-14'), null);
    // Earlier BS year is accepted when marked explicitly as BS (e.g. DOB).
    assert.deepEqual(ymd(parseBsDate('2055-01-01 BS')?.date ?? null), [1998, 4, 14]);
  });

  test('parses Romanized Nepali month names', () => {
    assert.deepEqual(ymd(parseBsDate('10 Bhadra 2082')?.date ?? null), [2025, 8, 26]);
    assert.deepEqual(ymd(parseBsDate('Bhadra 10, 2082 BS')?.date ?? null), [2025, 8, 26]);
    assert.deepEqual(ymd(parseBsDate('1 Baisakh 2081')?.date ?? null), [2024, 4, 13]);
  });
});

describe('vault BS integration', () => {
  test('parses BS dates, rejects invalid BS dates without falling back to AD, and formats AD dates', () => {
    assert.deepEqual(ymd(parseDate('2082-05-10 BS')), [2025, 8, 26]);
    assert.deepEqual(ymd(parseDate('2082/05/10 BS')), [2025, 8, 26]);
    assert.deepEqual(ymd(parseDate('2082-05-10')), [2025, 8, 26]);
    assert.equal(parseDate('2081-09-30'), null);
    assert.equal(parseDate('1999-01-01 BS'), null);

    const parsed = parseVaultDate('2082-05-10 BS');
    assert.equal(parsed?.calendar, 'bs');
    assert.equal(formatBsField('2082-05-10 BS', parsed!.date), '2082-05-10 BS · 26 Aug 2025');
    assert.equal(bsAdSuffix('2082-05-10 BS', parsed!.date), ' · 26 Aug 2025');
    assert.equal(formatBsField('2082-05-10', parsed!.date), '2082-05-10 BS · 26 Aug 2025');
    assert.equal(bsAdSuffix('2082-05-10', parsed!.date), ' BS · 26 Aug 2025');
  });

  test('computes upcoming and overdue expiries for BS document fields', () => {
    const bluebook: VaultItem = {
      id: 'bluebook',
      kind: 'vehicle',
      title: 'Bluebook',
      fields: [{ label: 'Registration expires', value: '2083-09-10 BS' }],
      photos: [],
      createdAt: 0,
      updatedAt: 0,
    };
    const license: VaultItem = {
      id: 'license',
      kind: 'id',
      title: 'License',
      fields: [{ label: 'Expires', value: '2083-08-20' }],
      photos: [],
      createdAt: 0,
      updatedAt: 0,
    };
    // Today: AD 2026-12-14 = BS 2083-08-28.
    const due = dueSoon([bluebook, license], new Date(2026, 11, 14, 15));
    assert.deepEqual(
      due.map((e) => [e.item.id, e.days, e.calendar]),
      [
        ['license', -8, 'bs'],
        ['bluebook', 11, 'bs'],
      ],
    );
    assert.equal(formatBsField(due[0].value, due[0].date), '2083-08-20 BS · 6 Dec 2026');
    assert.equal(formatBsField(due[1].value, due[1].date), '2083-09-10 BS · 25 Dec 2026');
  });
});
