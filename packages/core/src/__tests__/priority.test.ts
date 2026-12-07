import { describe, expect, it } from 'vitest';
import { createGoalSchema, GOAL_PRIORITIES, PRIORITY_WEIGHT, priorityOfWeight, weightForPriority } from '@progress-graph/core';

describe('goal priority', () => {
  it('reads every stored weight as one priority', () => {
    const read = Array.from({ length: 10 }, (_, index) => priorityOfWeight(index + 1));
    expect(read).toEqual(['low', 'low', 'low', 'medium', 'medium', 'medium', 'high', 'high', 'high', 'high']);
  });

  it('saves a valid goal weight for each priority that reads back as the same priority', () => {
    for (const priority of GOAL_PRIORITIES) {
      const weight = PRIORITY_WEIGHT[priority];
      expect(priorityOfWeight(weight)).toBe(priority);
      expect(createGoalSchema.safeParse({ title: 'Read', category: 'Mind', cadence: 'daily', weight }).success).toBe(true);
    }
  });

  it('keeps a stored weight while its priority is unchanged and resets it when the priority changes', () => {
    expect(weightForPriority('medium')).toBe(5);
    expect(weightForPriority('high', 7)).toBe(7);
    expect(weightForPriority('high', 10)).toBe(10);
    expect(weightForPriority('low', 1)).toBe(1);
    expect(weightForPriority('medium', 7)).toBe(5);
    expect(weightForPriority('low', 7)).toBe(2);
  });
});
