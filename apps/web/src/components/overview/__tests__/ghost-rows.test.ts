import { describe, expect, it } from 'vitest';
import { computeGhostComparison, computeMomentumAndScores } from '@progress-graph/core';
import type { CheckIn, ComputeMomentumOptions, GhostComparison, Goal, MomentumPoint } from '@progress-graph/core';
import { ghostHint, ghostRows, leadText, momentumScale, periodScore } from '@/components/overview/ghost-rows';

const END = '2026-06-30';
const goals: Goal[] = [
  { id: 'read', title: 'Read', category: 'Mind', cadence: 'daily', weight: 2, createdAt: '2026-05-01T08:00:00.000Z' },
];
// The previous week is all done; this week alternates done and missed.
const checkIns: CheckIn[] = [
  ...['17', '18', '19', '20', '21', '22', '23'].map((day) => ({
    goalId: 'read', periodKey: `2026-06-${day}`, status: 'done' as const, createdAt: `2026-06-${day}T20:00:00.000Z`,
  })),
  ...['24', '25', '26', '27', '28', '29', '30'].map((day, i) => ({
    goalId: 'read', periodKey: `2026-06-${day}`, status: i % 2 ? 'not_done' as const : 'done' as const, createdAt: `2026-06-${day}T20:00:00.000Z`,
  })),
];

function views(overrides: Partial<ComputeMomentumOptions> = {}) {
  const options: ComputeMomentumOptions = { goals, checkIns, endDateKey: END, range: '7d', ...overrides };
  const { points } = computeMomentumAndScores(options);
  return { points, ghost: computeGhostComparison({ ...options, current: points }) };
}

function point(overrides: Partial<MomentumPoint>): MomentumPoint {
  return {
    periodKey: '2026-06-30', label: 'Jun 30', index: 100, delta: 0, completionRate: null,
    doneCount: 0, semiDoneCount: 0, notDoneCount: 0, pendingCount: 0, totalWeight: 0, earnedWeight: 0, ...overrides,
  };
}

describe('ghostRows', () => {
  it('pairs each point with the ghost at the same offset', () => {
    const { points, ghost } = views();
    if (!ghost.available) throw new Error('expected a ghost');
    const rows = ghostRows(points, ghost);

    expect(rows).toHaveLength(points.length);
    rows.forEach((row, offset) => {
      const shadow = ghost.points[offset];
      expect(row).toMatchObject(points[offset]);
      expect(row.ghostIndex).toBe(shadow.index);
      expect(row.ghostCompletionRate).toBe(shadow.completionRate);
      expect(row.ghostLabel).toBe(shadow.label);
      expect(row.ghostPeriodKey).toBe(shadow.periodKey);
      expect(row.lead).toBeCloseTo(points[offset].index - shadow.index!);
    });
    expect(rows[1]).toMatchObject({ completionRate: 0, ghostCompletionRate: 100, scoreLead: -100 });
    expect(rows.at(-1)?.lead).toBeCloseTo(ghost.summary.lead);
  });

  it('leaves every ghost field null without a ghost', () => {
    const { points } = views();
    const unavailable: GhostComparison = { available: false, reason: 'all_range' };
    for (const rows of [ghostRows(points), ghostRows(points, unavailable)]) {
      expect(rows.map(({ ghostIndex, ghostCompletionRate, ghostLabel, ghostPeriodKey, lead, scoreLead }) => (
        [ghostIndex, ghostCompletionRate, ghostLabel, ghostPeriodKey, lead, scoreLead]
      ))).toEqual(points.map(() => [null, null, null, null, null, null]));
    }
  });

  it('has no lead where the ghost predates every goal or a side is unscored', () => {
    const ghost: GhostComparison = {
      available: true,
      startDateKey: '2026-06-22',
      endDateKey: '2026-06-23',
      shift: { unit: 'day', amount: 2 },
      points: [
        { periodKey: '2026-06-22', label: 'Jun 22', index: null, completionRate: null },
        { periodKey: '2026-06-23', label: 'Jun 23', index: 98, completionRate: 50 },
      ],
      summary: {
        comparedOffset: 1, currentIndex: 103, ghostIndex: 98, lead: 5, status: 'ahead', currentScore: null,
        ghostScore: 50, scoreLead: null, firstOffset: 1, daysAhead: 1, daysLevel: 0, daysBehind: 0,
      },
    };
    const rows = ghostRows([point({ index: 101, completionRate: 80 }), point({ index: 103 })], ghost);
    expect(rows.map((row) => [row.lead, row.scoreLead])).toEqual([[null, null], [5, null]]);
  });
});

describe('momentumScale', () => {
  it('spans the baseline, the line and the ghost', () => {
    const rows = ghostRows([point({ index: 104 }), point({ index: 112 })], {
      available: true,
      startDateKey: '2026-06-27',
      endDateKey: '2026-06-28',
      shift: { unit: 'day', amount: 2 },
      points: [
        { periodKey: '2026-06-27', label: 'Jun 27', index: 91, completionRate: 0 },
        { periodKey: '2026-06-28', label: 'Jun 28', index: null, completionRate: null },
      ],
      summary: {
        comparedOffset: 1, currentIndex: 112, ghostIndex: 91, lead: 21, status: 'ahead', currentScore: null,
        ghostScore: null, scoreLead: null, firstOffset: 0, daysAhead: 1, daysLevel: 0, daysBehind: 0,
      },
    });
    const { domain, ticks } = momentumScale(rows);
    expect(domain[0]).toBeLessThanOrEqual(91);
    expect(domain[1]).toBeGreaterThanOrEqual(112);
    expect(ticks[0]).toBe(domain[0]);
    expect(ticks.at(-1)).toBe(domain[1]);
  });

  it('falls back to a band around the baseline with no points', () => {
    expect(momentumScale(ghostRows([]))).toEqual({ domain: [99, 101], ticks: [99, 99.5, 100, 100.5, 101] });
  });
});

describe('leadText', () => {
  it('signs and names the lead from its rounded value', () => {
    expect(leadText(4.46, 1)).toEqual({ tone: 'done', text: '+4.5 ahead' });
    expect(leadText(-2.04, 1)).toEqual({ tone: 'miss', text: '−2.0 behind' });
    expect(leadText(7.2, 0, ' pts')).toEqual({ tone: 'done', text: '+7 pts ahead' });
    expect(leadText(0.04, 1)).toEqual({ tone: null, text: 'Level' });
    expect(leadText(-0.4, 0, ' pts')).toEqual({ tone: null, text: 'Level' });
  });
});

describe('ghostHint', () => {
  it('explains each unavailable reason and stays quiet otherwise', () => {
    expect(ghostHint({ available: false, reason: 'all_range' }, 'All')).toBe('Ghost needs 7D, 30D or 90D');
    expect(ghostHint({ available: false, reason: 'no_history' }, '30D')).toBe('Your ghost appears once you have 30D of history');
    expect(ghostHint(undefined, '30D')).toBeNull();
    expect(ghostHint(views().ghost, '7D')).toBeNull();
  });
});

describe('periodScore', () => {
  const points = [
    { totalWeight: 2, earnedWeight: 2 },
    { totalWeight: 2, earnedWeight: 0 },
  ];

  it('uses the summary rate when present, including 0', () => {
    expect(periodScore({ weightedCompletionRate: 72 }, points)).toBe(72);
    expect(periodScore({ weightedCompletionRate: 0 }, points)).toBe(0);
  });

  it('keeps an explicit null as unscored', () => {
    expect(periodScore({ weightedCompletionRate: null }, points)).toBeNull();
  });

  it('derives the rate from points for summaries cached before 1.2', () => {
    const legacy = {} as { weightedCompletionRate: number | null };
    expect(periodScore(legacy, points)).toBe(50);
    expect(periodScore(legacy, [])).toBeNull();
  });
});
