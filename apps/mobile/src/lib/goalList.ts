/** How Today orders a day's goals, and which one is open. */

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
