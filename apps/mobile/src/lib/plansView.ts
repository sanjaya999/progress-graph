/** What Plans shows: a collection's goals by how often they come, and how far this period is. Free of React Native, so it runs under `node --test`. */
import { isOpenGoal, repeatOf } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus, Repeat } from '@progress-graph/core';

export const REPEATS = ['daily', 'weekly', 'monthly', 'once'] as const satisfies readonly Repeat[];

export const REPEAT_NAME: Record<Repeat, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', once: 'Once' };

/** The word under a cover's count. */
export const PERIOD_WORD: Record<Repeat, string> = { daily: 'today', weekly: 'this week', monthly: 'this month', once: 'done' };

const inCollection = (goal: Goal, collectionId: string | undefined) => collectionId === undefined || goal.collectionId === collectionId;

/** Goals still going of one collection, or of all; the ones worth most first, otherwise in the person's order. */
export function goingGoals<G extends Goal>(goals: readonly G[], today: string, collectionId?: string): G[] {
  return goals.filter((goal) => inCollection(goal, collectionId) && isOpenGoal(goal, today)).sort((a, b) => b.weight - a.weight);
}

/** Archived goals of one repeat. A one-day goal ends by itself and is never archived. */
export function archivedGoals<G extends Goal>(goals: readonly G[], repeat: Repeat, collectionId?: string): G[] {
  return goals.filter((goal) => inCollection(goal, collectionId) && goal.archivedAt && !goal.onDate && repeatOf(goal) === repeat);
}

/** Goals of one repeat that are done in the period that runs, and how many there are. */
export function progressOf(going: readonly Goal[], statuses: ReadonlyMap<string, RecordedCheckInStatus>, repeat: Repeat) {
  const goals = going.filter((goal) => repeatOf(goal) === repeat);
  return { done: goals.filter((goal) => statuses.get(goal.id) === 'done').length, total: goals.length };
}

export const goalCount = (count: number) => `${count} ${count === 1 ? 'goal' : 'goals'}`;

export const emptyText = (repeat: Repeat, collection?: string) =>
  `No ${repeat === 'once' ? 'one-day' : repeat} goals${collection ? ` in ${collection}` : ''} yet`;

/** The cover in front at a scroll position, when one ends where the next begins every `step`. */
export const coverAt = (scroll: number, step: number, count: number) => Math.max(0, Math.min(count - 1, Math.round(scroll / step)));
