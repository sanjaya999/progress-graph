import { describe, expect, it } from 'vitest';
import {
  computeMomentumAndScores, computeOutcomeDistribution, computeWeekdayPattern,
} from '@progress-graph/core';
import type { AnalyticsRange, Cadence, CheckIn, Goal } from '@progress-graph/core';
import { momentumViews } from '@/lib/analytics';

const END = '2026-06-30';
const goals: Goal[] = [
  { id: 'read', title: 'Read', category: 'Mind', cadence: 'daily', weight: 2, createdAt: '2026-01-01T08:00:00.000Z' },
  { id: 'gym', title: 'Gym', category: 'Health', cadence: 'weekly', weight: 5, createdAt: '2026-01-01T08:00:00.000Z' },
];
const checkIns: CheckIn[] = [
  { goalId: 'read', periodKey: '2026-06-01', status: 'done', createdAt: '2026-06-01T20:00:00.000Z' },
  { goalId: 'read', periodKey: '2026-06-29', status: 'semi_done', createdAt: '2026-06-29T20:00:00.000Z' },
  { goalId: 'gym', periodKey: '2026-W26', status: 'done', createdAt: '2026-06-25T20:00:00.000Z' },
];

const cases: Array<[AnalyticsRange, Cadence | 'all']> = [
  ['7d', 'all'], ['30d', 'daily'], ['30d', 'weekly'], ['90d', 'monthly'], ['all', 'all'],
];

describe('momentumViews', () => {
  it.each(cases)('keeps every existing %s %s view and adds ghost', (range, cadenceFilter) => {
    const views = momentumViews({ goals, checkIns }, END, range, cadenceFilter);
    const options = { goals, checkIns, endDateKey: END, range, cadenceFilter };
    const { points, summary } = computeMomentumAndScores(options);
    const dailyPoints = cadenceFilter === 'weekly' || cadenceFilter === 'monthly'
      ? computeMomentumAndScores({ ...options, dailyAxis: true }).points
      : points;

    expect(Object.keys(views)).toEqual(['points', 'summary', 'heatmap', 'weekdayPattern', 'outcomeDistribution', 'ghost']);
    expect(views.points).toEqual(points.map(({ doneWeight, semiDoneWeight, notDoneWeight, ...point }) => point));
    expect(views.summary).toEqual(summary);
    expect(views.weekdayPattern).toEqual(computeWeekdayPattern(dailyPoints));
    expect(views.outcomeDistribution).toEqual(computeOutcomeDistribution(points));
    expect(views.heatmap).toHaveLength(90);
    expect(views.heatmap.at(-1)?.dateKey).toBe(END);
  });

  it('returns an aligned ghost for a bounded range', () => {
    const { points, ghost } = momentumViews({ goals, checkIns }, END, '30d', 'all');
    if (!ghost.available) throw new Error(`ghost unavailable: ${ghost.reason}`);
    expect(ghost.shift).toEqual({ unit: 'day', amount: 30 });
    expect(ghost.points).toHaveLength(points.length);
    expect(ghost.points[0].periodKey).toBe('2026-05-02');
  });

  it('reports all_range for the all-time range', () => {
    expect(momentumViews({ goals, checkIns }, END, 'all', 'all').ghost).toEqual({ available: false, reason: 'all_range' });
  });
});
