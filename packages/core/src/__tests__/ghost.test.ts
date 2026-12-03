import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  computeGhostComparison,
  computeMomentumAndScores,
  niceScale,
} from '@progress-graph/core';
import type { CheckIn, ComputeMomentumOptions, GhostComparison, Goal } from '@progress-graph/core';

const END = '2026-06-30';

function goal(id: string, overrides: Partial<Goal> = {}): Goal {
  return { id, title: id, category: 'Health', cadence: 'daily', weight: 1, createdAt: '2026-01-01', ...overrides };
}

function log(goalId: string, periodKey: string, status: CheckIn['status'] = 'done', createdAt = periodKey): CheckIn {
  return { goalId, periodKey, status, createdAt };
}

function compare(goals: Goal[], checkIns: CheckIn[], options: Partial<ComputeMomentumOptions> = {}) {
  const base: ComputeMomentumOptions = { goals, checkIns, endDateKey: END, range: '7d', ...options };
  const { points } = computeMomentumAndScores(base);
  return { current: points, ghost: computeGhostComparison({ ...base, current: points }) };
}

function available(ghost: GhostComparison) {
  if (!ghost.available) throw new Error(`ghost unavailable: ${ghost.reason}`);
  return ghost;
}

describe('addMonths', () => {
  it('clamps the day to the target month', () => {
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2028-03-31', -1)).toBe('2028-02-29');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-05-31', -1)).toBe('2026-04-30');
  });

  it('crosses year boundaries in both directions', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addMonths('2026-03-15', -27)).toBe('2023-12-15');
    expect(addMonths('2026-03-15', 0)).toBe('2026-03-15');
  });

  it('rejects fractional months and years outside 0000-9999', () => {
    expect(() => addMonths('2026-03-15', 0.5)).toThrow(RangeError);
    expect(() => addMonths('0000-01-15', -1)).toThrow(RangeError);
    expect(() => addMonths('2026-02-30', 1)).toThrow(RangeError);
  });
});

describe('computeGhostComparison windows', () => {
  it.each([['7d', 7], ['30d', 30], ['90d', 90]] as const)('shifts a %s daily window back by its length', (range, days) => {
    const { current, ghost } = compare([goal('read')], [], { range });
    const result = available(ghost);
    expect(result.shift).toEqual({ unit: 'day', amount: days });
    expect(result.endDateKey).toBe(addDays(END, -days));
    expect(result.startDateKey).toBe(addDays(END, 1 - 2 * days));
    expect(result.points).toHaveLength(current.length);
    expect(result.points.map((point) => point.periodKey))
      .toEqual(current.map((point) => addDays(point.periodKey, -days)));
  });

  it.each([
    ['2026-06-30', 5, '2026-W23', '2026-W18'],
    ['2026-07-06', 6, '2026-W23', '2026-W17'],
  ])('shifts a weekly window ending %s by its %i weeks without overlap', (endDateKey, weeks, firstCurrent, firstGhost) => {
    const { current, ghost } = compare([goal('gym', { cadence: 'weekly' })], [], {
      endDateKey, range: '30d', cadenceFilter: 'weekly',
    });
    const result = available(ghost);
    expect(current).toHaveLength(weeks);
    expect(current[0].periodKey).toBe(firstCurrent);
    expect(result.shift).toEqual({ unit: 'week', amount: weeks });
    expect(result.endDateKey).toBe(addDays(endDateKey, -7 * weeks));
    expect(result.points).toHaveLength(weeks);
    expect(result.points[0].periodKey).toBe(firstGhost);
    expect(result.points[weeks - 1].periodKey < current[0].periodKey).toBe(true);
  });

  it.each([
    ['2026-03-31', '2026-02-28', '2026-02-02'],
    ['2028-03-31', '2028-02-29', '2028-02-02'],
  ])('clamps a monthly window ending %s to February', (endDateKey, ghostEnd, ghostStart) => {
    const year = endDateKey.slice(0, 4);
    const { current, ghost } = compare(
      [goal('budget', { cadence: 'monthly', createdAt: '2025-01-01' })],
      [log('budget', `${year}-02`, 'done', ghostEnd)],
      { endDateKey, range: '30d', cadenceFilter: 'monthly' },
    );
    const result = available(ghost);
    expect(current.map((point) => point.periodKey)).toEqual([`${year}-03`]);
    expect(result.shift).toEqual({ unit: 'month', amount: 1 });
    expect(result.endDateKey).toBe(ghostEnd);
    expect(result.startDateKey).toBe(ghostStart);
    expect(result.points.map((point) => point.periodKey)).toEqual([`${year}-02`]);
    expect(result.points[0].completionRate).toBe(100);
  });

  it('shifts a two-month window by two calendar months', () => {
    const { ghost } = compare(
      [goal('budget', { cadence: 'monthly', createdAt: '2025-01-01' })],
      [],
      { endDateKey: '2026-03-15', range: '30d', cadenceFilter: 'monthly' },
    );
    const result = available(ghost);
    expect(result.shift).toEqual({ unit: 'month', amount: 2 });
    expect(result.points.map((point) => point.periodKey)).toEqual(['2025-12', '2026-01']);
  });
});

describe('computeGhostComparison availability', () => {
  it('has no ghost for the all-time range', () => {
    expect(compare([goal('read')], [], { range: 'all' }).ghost).toEqual({ available: false, reason: 'all_range' });
  });

  it('has no history for a brand-new user', () => {
    expect(compare([], []).ghost).toEqual({ available: false, reason: 'no_history' });
    expect(compare([goal('read', { createdAt: END })], [log('read', END)]).ghost)
      .toEqual({ available: false, reason: 'no_history' });
  });

  it('has no history when the ghost window has no scored points', () => {
    // Created on the ghost's last day with nothing logged, so that day scores nothing.
    const { ghost } = compare([goal('read', { createdAt: '2026-06-23' })], []);
    expect(ghost).toEqual({ available: false, reason: 'no_history' });
  });

  it('has no history when every goal was archived before the ghost window', () => {
    const { ghost } = compare([goal('read', { archivedAt: '2026-06-10' })], []);
    expect(ghost).toEqual({ available: false, reason: 'no_history' });
  });

  it('keeps goals archived after the ghost window in the ghost', () => {
    const { current, ghost } = compare([goal('read', { archivedAt: '2026-06-23' })], [log('read', '2026-06-18')]);
    const result = available(ghost);
    expect(current.every((point) => point.totalWeight === 0)).toBe(true);
    expect(result.points[1].completionRate).toBe(100);
    expect(result.points[0].completionRate).toBe(0);
  });

  it('returns no history instead of throwing near year 0000', () => {
    const current = computeMomentumAndScores({ goals: [], checkIns: [], endDateKey: '0000-02-15', range: '30d' }).points;
    expect(computeGhostComparison({ goals: [goal('read')], checkIns: [], endDateKey: '0000-02-15', range: '30d', current }))
      .toEqual({ available: false, reason: 'no_history' });
    const monthly = computeMomentumAndScores({
      goals: [], checkIns: [], endDateKey: '0000-02-15', range: '30d', cadenceFilter: 'monthly',
    }).points;
    expect(computeGhostComparison({
      goals: [goal('read')], checkIns: [], endDateKey: '0000-02-15', range: '30d', cadenceFilter: 'monthly', current: monthly,
    })).toEqual({ available: false, reason: 'no_history' });
  });
});

describe('computeGhostComparison scoring', () => {
  // Ghost Jun 17-23: done once, then missed. Current Jun 24-30: missed once, then done, today unlogged.
  const checkIns = [
    log('read', '2026-06-17'),
    log('read', '2026-06-24', 'not_done'),
    ...['25', '26', '27', '28', '29'].map((day) => log('read', `2026-06-${day}`)),
  ];

  it('compares the last full day while today is unlogged', () => {
    const result = available(compare([goal('read')], checkIns).ghost);
    expect(result.points.map((point) => point.index)).toEqual([101, 100, 99, 98, 97, 96, 95]);
    expect(result.summary).toMatchObject({
      comparedOffset: 5,
      currentIndex: 104,
      ghostIndex: 96,
      lead: 8,
      status: 'ahead',
      firstOffset: 0,
      daysAhead: 4,
      daysLevel: 1,
      daysBehind: 1,
    });
    expect(result.summary.currentScore).toBeCloseTo(500 / 6);
    expect(result.summary.ghostScore).toBeCloseTo(100 / 6);
    expect(result.summary.scoreLead).toBeCloseTo(400 / 6);
  });

  it('compares today once it is logged', () => {
    const result = available(compare([goal('read')], [...checkIns, log('read', END)]).ghost);
    expect(result.summary).toMatchObject({ comparedOffset: 6, currentIndex: 105, ghostIndex: 95, lead: 10 });
  });

  it('never skips the last point on a weekly axis', () => {
    const { current, ghost } = compare([goal('gym', { cadence: 'weekly' })], [], { range: '30d', cadenceFilter: 'weekly' });
    expect(current[current.length - 1].pendingCount).toBe(1);
    expect(available(ghost).summary.comparedOffset).toBe(current.length - 1);
  });

  it('reports behind when the ghost leads', () => {
    const result = available(compare([goal('read')], [log('read', '2026-06-17'), log('read', '2026-06-18')]).ghost);
    expect(result.summary).toMatchObject({ lead: -4, status: 'behind', daysBehind: 6, daysAhead: 0 });
  });

  it.each([[0.04, 'level'], [0.06, 'ahead']] as const)('treats a lead of %s as %s', (weight, status) => {
    // The current window turns one ghost miss into a semi-done day.
    const result = available(compare([goal('read', { weight })], [log('read', '2026-06-24', 'semi_done')]).ghost);
    expect(result.summary.lead).toBeCloseTo(weight);
    expect(result.summary.status).toBe(status);
  });

  it('counts check-ins backfilled after the ghost window', () => {
    const result = available(compare([goal('read')], [log('read', '2026-06-18', 'done', '2026-06-29T09:00:00.000Z')]).ghost);
    expect(result.points[1].completionRate).toBe(100);
    expect(result.points[1].index).toBe(100);
  });

  it('blanks ghost points before the earliest goal existed', () => {
    const result = available(compare([goal('read', { createdAt: '2026-06-20' })], []).ghost);
    expect(result.points.map((point) => point.index)).toEqual([null, null, null, 100, 99, 98, 97]);
    expect(result.points[2]).toMatchObject({ periodKey: '2026-06-19', completionRate: null });
    expect(result.summary).toMatchObject({ firstOffset: 3, daysAhead: 0, daysLevel: 0, daysBehind: 3 });
  });

  it('scores an unlogged goal on the ghost window\'s last day as a miss', () => {
    const result = available(compare([goal('read')], [log('read', '2026-06-22')]).ghost);
    expect(result.endDateKey).toBe('2026-06-23');
    expect(result.points[6]).toMatchObject({ periodKey: '2026-06-23', completionRate: 0, index: 95 });
  });

  it('measures the lead only over offsets the ghost covers', () => {
    // Ghost history starts Jun 20 (offset 3). The current window is done every day,
    // the ghost on its four covered days, so the shared stretch is identical.
    const goals = [goal('read', { createdAt: '2026-06-20' })];
    const days = ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30'];
    const result = available(compare(goals, days.map((day) => log('read', `2026-06-${day}`))).ghost);
    expect(result.summary).toMatchObject({
      firstOffset: 3,
      comparedOffset: 6,
      currentIndex: 107,
      ghostIndex: 104,
      lead: 0,
      status: 'level',
      currentScore: 100,
      ghostScore: 100,
      scoreLead: 0,
      daysAhead: 0,
      daysLevel: 4,
      daysBehind: 0,
    });
  });

  it('starts coverage at the earliest goal active in the ghost window', () => {
    const goals = [
      goal('old', { createdAt: '2026-01-01', archivedAt: '2026-06-10' }),
      goal('read', { createdAt: '2026-06-20' }),
    ];
    expect(available(compare(goals, []).ghost).summary.firstOffset).toBe(3);
  });

  it('measures coverage from goals in the selected cadence only', () => {
    const goals = [goal('read', { createdAt: '2026-06-20' }), goal('gym', { cadence: 'weekly' })];
    expect(available(compare(goals, [], { cadenceFilter: 'daily' }).ghost).summary.firstOffset).toBe(3);
    expect(available(compare(goals, [], { cadenceFilter: 'all' }).ghost).summary.firstOffset).toBe(0);
  });

  it('ignores goals outside the selected cadence', () => {
    const goals = [goal('read'), goal('gym', { cadence: 'weekly', weight: 10 })];
    const daily = available(compare(goals, [log('gym', '2026-W25', 'done', '2026-06-18')], { cadenceFilter: 'daily' }).ghost);
    expect(daily.points.map((point) => point.index)).toEqual([99, 98, 97, 96, 95, 94, 93]);
  });
});

describe('computeGhostComparison time zones', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it('returns the same ghost across DST boundaries in any process time zone', () => {
    const run = () => compare([goal('read')], [log('read', '2026-02-20'), log('read', '2026-03-09')], {
      endDateKey: '2026-03-31', range: '30d',
    }).ghost;
    process.env.TZ = 'UTC';
    const utc = run();
    for (const zone of ['America/New_York', 'Europe/London', 'Pacific/Auckland', 'Asia/Kathmandu']) {
      process.env.TZ = zone;
      expect(run()).toEqual(utc);
    }
    expect(available(utc).startDateKey).toBe('2026-01-31');
  });
});

describe('weightedCompletionRate', () => {
  it('weights completion by goal weight across the range', () => {
    const goals = [goal('big', { weight: 3, createdAt: '2026-06-29' }), goal('small', { createdAt: '2026-06-29' })];
    const { summary } = computeMomentumAndScores({
      goals,
      checkIns: [log('big', '2026-06-29'), log('small', '2026-06-29', 'not_done'), log('small', END)],
      endDateKey: END,
      range: 'all',
    });
    expect(summary.avgCompletionRate).toBe(87.5);
    expect(summary.weightedCompletionRate).toBe(80);
  });

  it('is null when nothing is scored', () => {
    const { summary } = computeMomentumAndScores({ goals: [goal('read', { createdAt: END })], checkIns: [], endDateKey: END, range: '7d' });
    expect(summary.weightedCompletionRate).toBeNull();
  });
});

describe('niceScale', () => {
  it('rounds bounds outward to a nice step', () => {
    expect(niceScale([96.5, 103])).toEqual({ min: 96, max: 104, ticks: [96, 98, 100, 102, 104] });
  });

  it('pins floor and ceil', () => {
    expect(niceScale([10, 40], { floor: 0 })).toEqual({ min: 0, max: 40, ticks: [0, 10, 20, 30, 40] });
    expect(niceScale([55], { floor: 0, ceil: 100 })).toEqual({ min: 0, max: 100, ticks: [0, 25, 50, 75, 100] });
  });

  it('widens flat series around the value, or upward from a floor', () => {
    expect(niceScale([100, 100])).toEqual({ min: 99, max: 101, ticks: [99, 99.5, 100, 100.5, 101] });
    expect(niceScale([0, 0], { floor: 0 })).toEqual({ min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] });
  });

  it('falls back to 0-1 for empty or non-finite input', () => {
    const unit = { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
    expect(niceScale([])).toEqual(unit);
    expect(niceScale([Number.NaN, Number.POSITIVE_INFINITY])).toEqual(unit);
  });

  it('never produces NaN when a pinned floor sits above the data', () => {
    expect(niceScale([-5, -2], { floor: 0 })).toEqual({ min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] });
    expect(niceScale([5, 8], { ceil: 0 })).toEqual({ min: -1, max: 0, ticks: [-1, -0.75, -0.5, -0.25, 0] });
  });

  it('keeps ticks distinct and increasing on a tiny span', () => {
    const { min, max, ticks } = niceScale([100, 100.000002]);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(min).toBeLessThanOrEqual(100);
    expect(max).toBeGreaterThanOrEqual(100.000002);
    expect(ticks.every(Number.isFinite)).toBe(true);
  });

  it('treats a span below the resolution of large values as flat', () => {
    for (const values of [[1e6, 1e6 + 0.000002], [1e9, 1e9 + 1e-5]]) {
      const { min, max, ticks } = niceScale(values);
      expect(new Set(ticks).size).toBe(ticks.length);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(min).toBeLessThanOrEqual(values[0]);
      expect(max).toBeGreaterThanOrEqual(values[1]);
    }
  });

  it('keeps an explicit ceil when it sits below the data', () => {
    expect(niceScale([5, 8], { ceil: 0 }).max).toBe(0);
    expect(niceScale([5, 8], { floor: 10, ceil: 2 })).toMatchObject({ min: 10 });
  });

  it('returns pinned bounds exactly, with ticks inside them', () => {
    expect(niceScale([10, 40], { floor: 5 })).toEqual({ min: 5, max: 40, ticks: [10, 20, 30, 40] });
    expect(niceScale([12, 37], { ceil: 37 })).toEqual({ min: 10, max: 37, ticks: [10, 20, 30] });
    expect(niceScale([1, 2], { floor: 0.5, ceil: 2.5 })).toEqual({ min: 0.5, max: 2.5, ticks: [0.5, 1, 1.5, 2, 2.5] });
  });

  it('honors tickCount', () => {
    expect(niceScale([0, 100], { tickCount: 2 })).toEqual({ min: 0, max: 100, ticks: [0, 50, 100] });
  });
});
