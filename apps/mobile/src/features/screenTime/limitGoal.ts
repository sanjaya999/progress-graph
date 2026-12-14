import { weightForPriority } from '@progress-graph/core';

import { api } from '../../lib/api';
import { goalLinks, setGoalRule } from '../../lib/goalLinks';
import { formatDuration } from '../../lib/screenTime';
import type { LimitScope } from '../../lib/screenTime';
import { syncAutoGoals } from '../syncAutoGoals';

export const goalTitle = (limitMs: number, scope: LimitScope) =>
  scope === 'all' ? `Phone under ${formatDuration(limitMs)}` : `Social & video under ${formatDuration(limitMs)}`;

export async function createLimitGoal(limitMs: number, scope: LimitScope) {
  const { goal } = await api.goals.create({
    title: goalTitle(limitMs, scope),
    category: 'Wellbeing',
    cadence: 'daily',
    weight: weightForPriority('medium'),
  });
  await setGoalRule(goal.id, { source: { kind: 'screen' }, days: 1 }, true);
  void syncAutoGoals();
}

export async function renameLimitGoal(limitMs: number, scope: LimitScope): Promise<void> {
  const link = goalLinks().find((item) => item.followLimit);
  if (link) await api.goals.update(link.goalId, { title: goalTitle(limitMs, scope) }).catch(() => undefined);
}
