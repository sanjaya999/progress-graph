import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dayResult, evaluatePeriods, migrateLimit, openPeriods, parseRule, periodResult, sourceDraft } from '../autoGoals.ts';
import type { DayFacts, GoalLink, GoalSource } from '../autoGoals.ts';
import { createOutbox } from '../outbox.ts';
import type { OutboxOp } from '../outbox.ts';

const link: GoalLink = {
  goalId: 'g', linkedAt: new Date(2026, 11, 1).getTime(), source: { kind: 'workout' }, days: 1,
};
const hour = 3_600_000;
const nutrition: NonNullable<DayFacts['nutrition']> = {
  summary: {
    calories: 2000, protein: 75, waterMl: 2000, carbs: 0, fat: 0, remainingCalories: 0, surplusCalories: 0,
    proteinPercent: 75, carbsPercent: 0, fatPercent: 0, waterPercent: 100,
  },
  target: { calories: 2000, protein: 100, waterMl: 2000, carbs: 0, fat: 0 },
  logs: [{ dateKey: '2026-12-12', mealType: 'lunch', name: 'Lunch', id: '1', calories: 2000, protein: 75, carbs: 0, fat: 0 }],
  weightLog: null,
};

test('workouts and weigh-ins finish immediately, absence waits and missing APIs never judge', () => {
  const workout = { kind: 'workout' } as const;
  const weight = { kind: 'weight' } as const;
  assert.equal(dayResult(workout, { workout: true }, false), 'done');
  assert.equal(dayResult(workout, { workout: false }, false), null);
  assert.equal(dayResult(workout, { workout: false }, true), 'not_done');
  assert.equal(dayResult(weight, { nutrition }, false), null);
  assert.equal(dayResult(weight, { nutrition }, true), 'not_done');
  const weightLog = { id: '1', weightKg: 70, dateKey: '2026-12-12' };
  assert.equal(dayResult(weight, { nutrition: { ...nutrition, weightLog } }, false), 'done');
  const all: GoalSource[] = [workout, weight, { kind: 'protein' }, { kind: 'waterMl' }, { kind: 'screen' },
    { kind: 'sleep', hours: 8 }, { kind: 'bedtime', time: '22:15' }, { kind: 'calories' },
    { kind: 'steps' }, { kind: 'walkKm', target: 3 }, { kind: 'walkMin', target: 30 }];
  for (const source of all) assert.equal(dayResult(source, {}, true), null);
});

test('walking auto-goals evaluate steps, distance and minutes, and treat missing data as unknown', () => {
  const walk = { steps: 6000, targetSteps: 8000, walkKm: 3.2, walkMin: 40 };
  assert.equal(dayResult({ kind: 'steps' }, { walk }, false), null);
  assert.equal(dayResult({ kind: 'steps' }, { walk }, true), 'semi_done');
  assert.equal(dayResult({ kind: 'steps', target: 6000 }, { walk }, false), 'done');
  assert.equal(dayResult({ kind: 'walkKm', target: 3 }, { walk }, false), 'done');
  assert.equal(dayResult({ kind: 'walkKm', target: 5 }, { walk }, true), 'not_done');
  assert.equal(dayResult({ kind: 'walkMin', target: 45 }, { walk }, true), 'semi_done');
  // Missing sensor / permission data stays null even on a closed day.
  const unknown = { steps: null, targetSteps: 8000, walkKm: null, walkMin: null };
  assert.equal(dayResult({ kind: 'steps' }, { walk: unknown }, true), null);
  assert.equal(dayResult({ kind: 'walkKm', target: 3 }, { walk: unknown }, true), null);
  assert.equal(dayResult({ kind: 'walkMin', target: 30 }, { walk: unknown }, true), null);
  assert.deepEqual(parseRule({ kind: 'steps', amount: '', time: '23:00', days: '1' }, 'daily'), { days: 1, source: { kind: 'steps' } });
  assert.deepEqual(parseRule({ kind: 'walkKm', amount: '4.5', time: '23:00', days: '5' }, 'weekly'), { days: 5, source: { kind: 'walkKm', target: 4.5 } });
  assert.deepEqual(parseRule({ kind: 'walkMin', amount: '30', time: '23:00', days: '4' }, 'weekly'), { days: 4, source: { kind: 'walkMin', target: 30 } });
});

test('minimums follow nutrition targets or overrides, including exact and partial boundaries', () => {
  assert.equal(dayResult({ kind: 'protein' }, { nutrition }, false), null);
  assert.equal(dayResult({ kind: 'protein' }, { nutrition }, true), 'semi_done');
  assert.equal(dayResult({ kind: 'protein', target: 101 }, { nutrition }, true), 'not_done');
  assert.equal(dayResult({ kind: 'protein', target: 75 }, { nutrition }, false), 'done');
  assert.equal(dayResult({ kind: 'waterMl' }, { nutrition }, false), 'done');
  assert.equal(dayResult({ kind: 'waterMl', target: 2500 }, { nutrition }, true), 'semi_done');
  assert.equal(dayResult({ kind: 'protein' }, { nutrition: { ...nutrition, target: { ...nutrition.target, protein: 0 } } }, true), null);
});

test('calories require food and a finished day, allow exactly the target and 25% over for semi', () => {
  const source = { kind: 'calories' } as const;
  assert.equal(dayResult(source, { nutrition }, false), null);
  assert.equal(dayResult(source, { nutrition: { ...nutrition, logs: [] } }, true), null);
  assert.equal(dayResult(source, { nutrition }, true), 'done');
  assert.equal(dayResult({ ...source, target: 1600 }, { nutrition }, true), 'semi_done');
  assert.equal(dayResult({ ...source, target: 1599 }, { nutrition }, true), 'not_done');
});

test('screen time waits through the day on either side of the strict limit', () => {
  for (const usedMs of [hour - 1, hour, hour + 1]) {
    const facts = { screen: { usedMs, limitMs: hour } };
    assert.equal(dayResult({ kind: 'screen' }, facts, false), null);
    assert.equal(dayResult({ kind: 'screen' }, facts, true), usedMs < hour ? 'done' : 'not_done');
  }
});

test('sleep duration and bedtime use the wake day and a clock that crosses midnight', () => {
  const lastUse = new Date(2026, 11, 12, 0, 15, 59).getTime();
  const night = { totalMs: 6 * hour, lastUse, firstUse: lastUse + 6 * hour, lastApp: null, checks: 1 };
  assert.equal(dayResult({ kind: 'sleep', hours: 6 }, { night }, false), 'done');
  assert.equal(dayResult({ kind: 'sleep', hours: 8 }, { night }, true), 'semi_done');
  assert.equal(dayResult({ kind: 'sleep', hours: 8.1 }, { night }, true), 'not_done');
  assert.equal(dayResult({ kind: 'bedtime', time: '00:15' }, { night }, false), 'done');
  assert.equal(dayResult({ kind: 'bedtime', time: '23:55' }, { night }, true), 'not_done');
  assert.equal(dayResult({ kind: 'bedtime', time: '00:01' }, { night: { ...night, lastUse: lastUse - hour } }, false), 'done');
});

test('migrates the existing limit only for its owner and keeps its original date exactly once', () => {
  const legacy = { goalId: 'g', linkedAt: new Date(2026, 11, 10, 22).getTime() };
  assert.deepEqual(migrateLimit([], legacy, [{ id: 'other' }]), []);
  const [migrated] = migrateLimit([], legacy, [{ id: 'g' }]);
  assert.deepEqual(migrated, { ...legacy, source: { kind: 'screen' }, days: 1, followLimit: true });
  assert.deepEqual(migrateLimit([migrated], legacy, [{ id: 'g' }]), [migrated]);
  const periods = openPeriods(migrated, 'daily', '2026-12-12', [{ goalId: 'g', periodKey: '2026-12-11' }]);
  assert.deepEqual(periods.map((p) => p.periodKey), ['2026-12-10', '2026-12-12']);
  const facts = { screen: { limitMs: hour, usedMs: hour - 1 } };
  assert.deepEqual(evaluatePeriods(migrated, 'daily', periods, '2026-12-12', {
    '2026-12-10': facts, '2026-12-12': facts,
  }).writes, [{ periodKey: '2026-12-10', autoDate: '2026-12-10', status: 'done' }]);
});

test('four dates including today, skipping every prior check-in and cleared period across year end', () => {
  const periods = openPeriods({ ...link, cleared: ['2027-01-01'] }, 'daily', '2027-01-02', [
    { goalId: 'other', periodKey: '2026-12-30' }, { goalId: 'g', periodKey: '2026-12-31' },
  ]);
  assert.deepEqual(periods.map((p) => p.periodKey), ['2026-12-30', '2027-01-02']);
  const plan = evaluatePeriods(link, 'daily', periods, '2027-01-02', {
    '2026-12-30': { workout: false }, '2026-12-31': { workout: true },
    '2027-01-01': { workout: true }, '2027-01-02': { workout: true },
  });
  assert.deepEqual(plan.writes.map((op) => [op.periodKey, op.status]), [['2026-12-30', 'not_done'], ['2027-01-02', 'done']]);
});

test('ISO weeks count distinct days, close Monday and never overwrite a weekly check-in', () => {
  const [week, next] = openPeriods(link, 'weekly', '2027-01-04', []);
  assert.equal(week.periodKey, '2026-W53');
  assert.equal(week.dates[0], '2026-12-28');
  assert.equal(next.periodKey, '2027-W01');
  const results = Object.fromEntries(week.dates.map((date, i) => [date, i < 3 ? 'done' as const : 'not_done' as const]));
  assert.equal(periodResult(week, 'weekly', 4, results), 'semi_done');
  assert.equal(periodResult(week, 'weekly', 5, results), 'not_done');
  assert.equal(periodResult(week, 'weekly', 4, {}), null);
  assert.equal(periodResult(next, 'weekly', 2, { '2027-01-04': 'done' }), null);
  assert.equal(periodResult(next, 'weekly', 1, { '2027-01-04': 'done' }), 'done');
  assert.deepEqual(openPeriods(link, 'weekly', '2027-01-04', [{ goalId: 'g', periodKey: week.periodKey }]), [next]);
});

test('longer periods remember earlier qualifying days without double-counting a repeated sync', () => {
  const monthly = { ...link, days: 3 };
  const first = openPeriods(monthly, 'monthly', '2026-12-04', []);
  const { updated } = evaluatePeriods(monthly, 'monthly', first, '2026-12-04', {
    '2026-12-01': { workout: true }, '2026-12-02': { workout: true }, '2026-12-03': { workout: false },
  });
  const periods = openPeriods(updated, 'monthly', '2027-01-01', []);
  assert.equal(periods[0].dates.length, 31);
  assert.equal(periods[1].dates.length, 1);
  const facts = { '2026-12-31': { workout: true }, '2027-01-01': { workout: false } };
  assert.deepEqual(evaluatePeriods(updated, 'monthly', periods, '2027-01-01', facts).writes,
    [{ periodKey: '2026-12', status: 'done', autoDate: '2026-12-31' }]);
});

test('local link midnight and four-day catch-up survive DST and fractional offsets', () => {
  const old = process.env.TZ;
  try {
    for (const zone of ['Asia/Kathmandu', 'America/New_York']) {
      process.env.TZ = zone;
      const linkedAt = new Date(2026, 2, 8, 0, 1).getTime();
      const days = openPeriods({ ...link, linkedAt }, 'daily', '2026-03-10', []);
      assert.deepEqual(days.map((day) => day.periodKey), ['2026-03-08', '2026-03-09', '2026-03-10']);
    }
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('queued manual taps and clears win in either order, including after an offline retry', async () => {
  const key = { goalId: 'g', periodKey: '2026-12-10' };
  const auto: OutboxOp = { ...key, kind: 'checkin.upsert', status: 'done', autoDate: key.periodKey };
  const gestures: OutboxOp[] = [
    { ...key, kind: 'checkin.upsert', status: 'semi_done', note: 'manually set' }, { ...key, kind: 'checkin.delete' },
  ];
  for (const manual of gestures) {
    for (const pair of [[manual, auto], [auto, manual]]) {
      const sent: OutboxOp[] = [];
      let online = false;
      const queue = createOutbox({
        storage: { read: async () => null, write: async () => {} },
        schedule: () => () => {},
        send: async (op) => {
          if (!online) throw Object.assign(new Error('offline'), { status: 0 });
          sent.push(op);
        },
      });
      await queue.attach({ userId: 'u', apiUrl: 'local' });
      for (const op of pair) {
        await queue.enqueue(op);
        await queue.drain();
      }
      online = true;
      await queue.drain();
      assert.deepEqual(sent, [manual]);
    }
  }
});

test('editor saves defaults, custom targets, 12-hour wheel values and manual unlink', () => {
  const manual = sourceDraft(null);
  assert.equal(parseRule(manual, 'weekly'), null);
  for (const kind of ['waterMl', 'protein', 'calories'] as const) {
    const draft = { ...manual, kind, days: '5' };
    assert.deepEqual(parseRule(draft, 'weekly'), { source: { kind }, days: 5 });
    assert.deepEqual(parseRule({ ...draft, amount: '125' }, 'daily'), { source: { kind, target: 125 }, days: 1 });
    assert.equal(typeof parseRule({ ...draft, amount: '0' }, 'daily'), 'string');
  }
  const rule = { days: 2, source: { kind: 'bedtime', time: '00:03' } } as const;
  assert.deepEqual(parseRule(sourceDraft(rule), 'weekly'), rule);
  assert.deepEqual(parseRule({ ...manual, kind: 'sleep', amount: '7,5' }, 'daily'), { source: { kind: 'sleep', hours: 7.5 }, days: 1 });
  for (const amount of ['', '0', '-1', 'NaN', '17']) {
    assert.equal(typeof parseRule({ ...manual, kind: 'sleep', amount }, 'daily'), 'string');
  }
});

test('only whole day targets fit a week or month', () => {
  for (const [cadence, max] of [['weekly', 7], ['monthly', 31]] as const) {
    const draft = sourceDraft({ days: max, source: { kind: 'workout' } });
    assert.deepEqual(parseRule(draft, cadence), { source: { kind: 'workout' }, days: max });
    for (const days of ['0', '0.5', '1.5', String(max + 1)]) {
      assert.equal(typeof parseRule({ ...draft, days }, cadence), 'string');
    }
  }
});

test('a full-month target fits February, even in a leap year', () => {
  const [month] = openPeriods({ ...link, days: 31 }, 'monthly', '2028-03-01', []);
  assert.equal(month.dates.length, 29);
  const results = Object.fromEntries(month.dates.map((date) => [date, 'done' as const]));
  assert.equal(periodResult(month, 'monthly', 31, results), 'done');
  assert.equal(periodResult(month, 'monthly', 31, { ...results, '2028-02-29': 'not_done' }), 'semi_done');
});

test('a failed read preserves a confirmed qualifying day, a new negative reading removes it', () => {
  const weekly: GoalLink = { ...link, days: 2, results: { '2026-12-08': 'done' } };
  const today = '2026-12-10';
  const periods = openPeriods(weekly, 'weekly', today, []);
  const facts = { '2026-12-08': {}, [today]: { workout: true } };
  const previous = evaluatePeriods(weekly, 'weekly', periods, today, facts);
  assert.deepEqual(previous.writes, [{ periodKey: '2026-W50', status: 'done', autoDate: today }]);
  assert.deepEqual(previous.updated.results, weekly.results);
  const removed = evaluatePeriods(weekly, 'weekly', periods, today, { ...facts, '2026-12-08': { workout: false } });
  assert.deepEqual(removed.writes, []);
  assert.deepEqual(removed.updated.results, { '2026-12-08': 'not_done' });
});
