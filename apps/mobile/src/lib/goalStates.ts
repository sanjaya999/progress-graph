/** Goals as the planner of reminders wants them, as they stand today. */
import { getPeriodEndDateKey, goalPeriodKey } from '@progress-graph/core';

import type { ServerCheckIn, ServerGoal } from './api';
import type { GoalState } from './reminderPlan';

export function goalStates(goals: readonly ServerGoal[], checkIns: readonly ServerCheckIn[], today: string): GoalState[] {
  return goals
    .filter((goal) => goal.onDate || !goal.archivedAt)
    .map((goal) => {
      const periodKey = goalPeriodKey(goal, today);
      return {
        id: goal.id,
        title: goal.title,
        cadence: goal.cadence,
        status: checkIns.find((row) => row.goalId === goal.id && row.periodKey === periodKey)?.status,
        periodEnd: goal.onDate ?? getPeriodEndDateKey(today, goal.cadence),
        onDate: goal.onDate,
      };
    });
}
