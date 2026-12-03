import { describe, expect, it } from 'vitest';
import { planOverviewGoals } from '@/components/overview/overview-goal-order';
import type { GoalRecord } from '@/lib/api-client';

const goals: Array<Pick<GoalRecord, 'id' | 'cadence' | 'weight'>> = [
  { id: 'week', cadence: 'weekly', weight: 9 },
  { id: 'logged-high', cadence: 'daily', weight: 10 },
  { id: 'daily-light', cadence: 'daily', weight: 2 },
  { id: 'daily-heavy', cadence: 'daily', weight: 8 },
  { id: 'month', cadence: 'monthly', weight: 7 },
  { id: 'logged-medium', cadence: 'daily', weight: 6 },
  { id: 'daily-medium', cadence: 'daily', weight: 4 },
  { id: 'logged-low', cadence: 'daily', weight: 1 },
];
const statusOf = (id: string) => id.startsWith('logged-') ? 'done' : 'pending';

describe('Overview goal order', () => {
  it('prioritizes open goals at eight rows and keeps cadence and weight order within each group', () => {
    expect(planOverviewGoals(goals, statusOf)).toEqual({
      foldable: true,
      ids: ['daily-heavy', 'daily-medium', 'daily-light', 'week', 'month', 'logged-high', 'logged-medium', 'logged-low'],
    });
  });

  it('keeps shorter lists unfolded and sorted by cadence and weight', () => {
    expect(planOverviewGoals(goals.slice(0, 7), statusOf)).toEqual({
      foldable: false,
      ids: ['logged-high', 'daily-heavy', 'logged-medium', 'daily-medium', 'daily-light', 'week', 'month'],
    });
  });
});
