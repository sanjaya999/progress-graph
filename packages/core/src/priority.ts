/**
 * Goals store an integer weight from 1 to 10, and people pick it as a priority.
 * Each priority sets one weight, and any stored weight reads back as one priority.
 */
export const GOAL_PRIORITIES = ['low', 'medium', 'high'] as const;

export type GoalPriority = (typeof GOAL_PRIORITIES)[number];

export const PRIORITY_WEIGHT: Record<GoalPriority, number> = { low: 2, medium: 5, high: 8 };

export const PRIORITY_LABEL: Record<GoalPriority, string> = { low: 'Low', medium: 'Medium', high: 'High' };

/** 1–3 is low, 4–6 is medium, 7–10 is high. */
export function priorityOfWeight(weight: number): GoalPriority {
  if (weight <= 3) return 'low';
  if (weight <= 6) return 'medium';
  return 'high';
}

/** The weight to save for a priority. A current weight that already reads as it is kept, so editing a goal never rewrites it unasked. */
export function weightForPriority(priority: GoalPriority, current?: number): number {
  return current !== undefined && priorityOfWeight(current) === priority ? current : PRIORITY_WEIGHT[priority];
}
