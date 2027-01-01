/** How the Overview check-in list orders and folds a day's goals. */

/** Rows a folded list shows. */
export const GOAL_PREVIEW = 5;

/** Lists this long or shorter show in full, so "Show all" always hides at least 3 rows. */
export const GOAL_FOLD_LIMIT = GOAL_PREVIEW + 2;

export interface GoalListPlan<G> {
  rows: G[];
  /** Goals behind "Show all". */
  hidden: number;
  foldable: boolean;
}

/**
 * Short lists keep the user's order. Long lists put goals without a check-in
 * first, so the folded preview shows what is left to do. Pass `answered` as
 * it was when the list was laid out, not live, so a tap never moves its row.
 */
export function planGoalList<G extends { id: string }>(
  goals: readonly G[],
  answered: ReadonlySet<string>,
  expanded: boolean,
): GoalListPlan<G> {
  if (goals.length <= GOAL_FOLD_LIMIT) return { rows: [...goals], hidden: 0, foldable: false };
  const ordered = [
    ...goals.filter((goal) => !answered.has(goal.id)),
    ...goals.filter((goal) => answered.has(goal.id)),
  ];
  if (expanded) return { rows: ordered, hidden: 0, foldable: true };
  return { rows: ordered.slice(0, GOAL_PREVIEW), hidden: ordered.length - GOAL_PREVIEW, foldable: true };
}

/**
 * Goals still to answer first, each group in the user's order. Pass `answered` as it was
 * when the list was laid out, not live, so an answer never moves its row.
 */
export function openFirst<G extends { id: string }>(goals: readonly G[], answered: ReadonlySet<string>): G[] {
  return [...goals.filter((goal) => !answered.has(goal.id)), ...goals.filter((goal) => answered.has(goal.id))];
}

/** The goal to open once `after` is answered: the next one without an answer, from the top. */
export function nextOpen<G extends { id: string }>(
  goals: readonly G[],
  answered: { has: (id: string) => boolean },
  after?: string,
): string | null {
  return goals.find((goal) => goal.id !== after && !answered.has(goal.id))?.id ?? null;
}

/** A goal change shown before the server confirms it: new fields, or null once deleted. */
export type GoalPatch = { archivedAt: string | null } | null;

export function patchGoals<G extends { id: string }>(goals: readonly G[], goalId: string, patch: GoalPatch): G[] {
  return patch === null
    ? goals.filter((goal) => goal.id !== goalId)
    : goals.map((goal) => (goal.id === goalId ? { ...goal, ...patch } : goal));
}
