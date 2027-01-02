/** What can be said about a goal, and what each answer adds to the index. */
import { STATUS_MOMENTUM_MULTIPLIER, STATUS_SCORE_FACTOR, weightedRate } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';

export const ANSWERS = [
  { status: 'done', word: 'Done' },
  { status: 'semi_done', word: 'Semi' },
  { status: 'not_done', word: 'Miss' },
] as const satisfies ReadonlyArray<{ status: RecordedCheckInStatus; word: string }>;

export const wordOf = (status: RecordedCheckInStatus | undefined) => ANSWERS.find((answer) => answer.status === status)?.word;

export const worth = (goal: Pick<Goal, 'weight'>, status: RecordedCheckInStatus | undefined) =>
  status ? goal.weight * STATUS_MOMENTUM_MULTIPLIER[status] : 0;

/** How the day stands: goals done, and the score of those answered; null before the first answer. */
export function tallyOf(goals: readonly Goal[], statuses: ReadonlyMap<string, RecordedCheckInStatus>) {
  const answered = goals.flatMap((goal) => {
    const status = statuses.get(goal.id);
    return status ? [{ totalWeight: goal.weight, earnedWeight: goal.weight * STATUS_SCORE_FACTOR[status] }] : [];
  });
  return { done: goals.filter((goal) => statuses.get(goal.id) === 'done').length, score: weightedRate(answered) };
}
