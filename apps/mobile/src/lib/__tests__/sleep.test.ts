import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EVENT, formatClock, impact } from '../screenTime.ts';
import { averageNight, estimateNights, rememberNights } from '../sleep.ts';

const hour = 3_600_000;
const at = (h: number, m = 0) => new Date(2026, 11, 12, h, m).getTime();
const key = '2026-12-12';
const { resumed, screenOff, screenOn, keyguardHidden, shutdown, startup } = EVENT;
type Row = [number, number, string?];

function estimate(rows: Row[], now = at(17)) {
  return estimateNights({
    times: rows.map(([time]) => time),
    types: rows.map(([, type]) => type),
    packages: rows.map((_, i) => i),
    packageNames: rows.map(([, , app]) => app ?? ''),
    classes: [], classNames: [],
  }, now, new Set(['launcher']));
}

const read = (rows: Row[], now?: number) => estimate(rows, now).nights;

test('an unconfirmed pickup rechecks once after one minute and cancels on screen-off', () => {
  const events: Row[] = [[at(-1), screenOff], [at(7), screenOn]];
  assert.equal(estimate(events, at(7) + 20_000).recheckAt, at(7, 1));
  assert.equal(estimate(events, at(7, 1)).recheckAt, null);
  assert.equal(estimate([...events, [at(7) + 30_000, screenOff]], at(7, 1)).recheckAt, null);
  assert.equal(estimate([[at(6), screenOff], [at(7), screenOn]], at(7)).recheckAt, null);
});

test('joins short checks, uses the first on event and keeps the app before bed', () => {
  const result = read([
    [at(-2), resumed, 'reader'], [at(-1, -1), resumed, 'launcher'], [at(-1), screenOff],
    [at(1), screenOn], [at(1) + 500, keyguardHidden], [at(1) + 59_999, screenOff],
    [at(3), resumed, 'chat'], [at(3) + 8000, screenOff],
    [at(7), screenOn], [at(7, 1), keyguardHidden], [at(7, 2), resumed, 'maps'],
  ]);
  assert.deepEqual(result, { [key]: { lastUse: at(-1), firstUse: at(7), totalMs: 8 * hour, checks: 2, lastApp: 'reader' } });
});

test('one minute splits sleep, keeps the longest gap including a bedtime after midnight', () => {
  const result = read([
    [at(-3), screenOff], [at(1), keyguardHidden], [at(1, 1), screenOff],
    [at(7, 1), resumed, 'clock'], [at(8), screenOff], [at(10), screenOn],
  ]);
  assert.equal(result[key].totalMs, 6 * hour);
  assert.equal(result[key].checks, 0);
  assert.equal(result[key].lastUse, at(1, 1));
});

test('no invented endpoints from partial data, brief checks or a reboot without shutdown', () => {
  assert.deepEqual(read([]), {});
  assert.deepEqual(read([[at(7), screenOn]]), {});
  assert.deepEqual(read([[at(-2), screenOff]]), {});
  assert.deepEqual(read([[at(-2), screenOff], [at(1), startup], [at(7), keyguardHidden]]), {});
  const events: Row[] = [[at(-1), shutdown], [at(6), startup], [at(7), keyguardHidden]];
  assert.deepEqual(read(events, at(7, 1) - 1), {});
  assert.equal(read(events, at(7, 1))[key].totalMs, 8 * hour);
});

test('rejects naps, long missing records and short overlaps, preserves real edges', () => {
  assert.deepEqual(read([[at(12), screenOff], [at(16), screenOn]]), {});
  assert.deepEqual(read([[at(-12), screenOff], [at(7), screenOn]]), {});
  assert.deepEqual(read([[at(10, 1), screenOff], [at(14), screenOn]]), {});
  assert.equal(read([[at(-5), screenOff], [at(6), screenOn]])[key].totalMs, 11 * hour);
  assert.equal(read([[at(10), screenOff], [at(13), screenOn]])[key].totalMs, 3 * hour);
});

test('averages bedtimes across midnight and retains only 180 calendar days, even with gaps', () => {
  const a = read([[at(-1), screenOff], [at(7), screenOn]])[key];
  const b = read([[at(1), screenOff], [at(7), screenOn]])[key];
  assert.equal(averageNight([]), null);
  const mean = averageNight([a, b]);
  assert.ok(mean);
  assert.equal(formatClock(mean.bedtime), '12:00 AM');
  assert.equal(mean.totalMs, 7 * hour);
  assert.deepEqual(rememberNights({ '2026-06-15': a, '2026-06-16': a, [key]: a }, { [key]: b }, at(12)),
    { '2026-06-16': a, [key]: a });
  assert.deepEqual(rememberNights({}, { [key]: b }, at(6)), {});
});

test('local wake day and elapsed time survive both DST changes and fractional offsets', () => {
  const old = process.env.TZ;
  try {
    for (const [zone, month, day, expected] of [
      ['America/New_York', 3, 8, 7], ['America/New_York', 11, 1, 9], ['Asia/Kathmandu', 3, 8, 8],
    ] as const) {
      process.env.TZ = zone;
      const wake = new Date(2026, month - 1, day, 7).getTime();
      const bed = new Date(2026, month - 1, day - 1, 23).getTime();
      const nights = read([[bed, screenOff], [wake, screenOn]], wake + hour);
      assert.equal(nights[month === 3 ? '2026-03-08' : '2026-11-01'].totalMs, expected * hour);
    }
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('exactly seven hours counts with longer nights, only after three finished days per group', () => {
  const nights = Object.fromEntries([5, 6, 6.5, 7, 8, 9].map((hours, i) => [String(i), { totalMs: hours * hour }]));
  const completion = new Map(Object.keys(nights).map((day) => [day, Number(day) >= 3 ? 1 : 0.5]));
  const result = impact(nights, completion, 7 * hour);
  assert.deepEqual(result?.busy, { days: 3, percent: 100 });
  assert.deepEqual(result?.calm, { days: 3, percent: 50 });
  completion.delete('4');
  assert.equal(impact(nights, completion, 7 * hour), null);
});
