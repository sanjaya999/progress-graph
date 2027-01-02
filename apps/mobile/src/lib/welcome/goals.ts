/** The goals of the walkthrough's last page, and how each picked one is saved exactly once. Free of React Native. */
import { PRIORITY_WEIGHT } from '@progress-graph/core';

import type { GoalInput } from '../api.ts';

export const IDEAS = ['Drink 2.5 L of water', 'Walk 20 minutes', 'Read 10 pages', 'Stretch 10 minutes', 'Lights out by 11 PM', 'No phone in bed'] as const;
/** As long as a goal's title may be. */
export const TITLE_LENGTH = 120;
export const PICKED_WEIGHT = PRIORITY_WEIGHT.medium;

const bare = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase();
const same = (title: string) => (other: string) => bare(other) === bare(title);

interface Choice {
  own: readonly string[];
  picks: readonly string[];
}

/** The ideas, then what somebody wrote. */
export const offered = (own: readonly string[]): string[] => [...IDEAS, ...own];

export const toggled = (picks: readonly string[], title: string): string[] =>
  (picks.includes(title) ? picks.filter((one) => one !== title) : [...picks, title]);

/** A written goal joins the others, picked. One that is there already is only picked. */
export function withOwn({ own, picks }: Choice, written: string): { own: string[]; picks: string[] } {
  const title = written.trim().replace(/\s+/g, ' ').slice(0, TITLE_LENGTH).trim();
  const known = offered(own).find(same(title));
  if (!title || (known && picks.includes(known))) return { own: [...own], picks: [...picks] };
  return known ? { own: [...own], picks: [...picks, known] } : { own: [...own, title], picks: [...picks, title] };
}

/** Picked goals the account does not have yet, in the order of the page. */
export const stillToSave = ({ own, picks }: Choice, there: readonly string[]): string[] =>
  offered(own).filter((title) => picks.includes(title) && !there.some(same(title)));

export const goalOf = (title: string): GoalInput => ({ title, category: 'General', cadence: 'daily', weight: PICKED_WEIGHT });

interface Listed {
  id: string;
  title: string;
}

interface Goals {
  /** Every goal the account has. */
  list: () => Promise<readonly Listed[]>;
  create: (goal: GoalInput) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}

export interface Saved {
  /** Picked goals that are in the account now. */
  saved: string[];
  /** What stopped the first one that is not. */
  error: unknown;
}

/** The second and later copies of a picked goal. */
export function copiesOf(picks: readonly string[], there: readonly Listed[]): Listed[] {
  return picks.flatMap((title) => there.filter((goal) => same(title)(goal.title)).slice(1));
}

/**
 * Saves the picked goals one by one. The server cannot tell a second try from a second goal, so it is asked
 * first what is there: an answer lost on the way back then counts as saved. Stops at the first that fails.
 *
 * Android sends a request again by itself when the connection breaks before the answer, which also makes
 * two of one goal. So it is asked once more at the end, and what there is twice goes.
 */
export async function savePicks(choice: Choice, goals: Goals): Promise<Saved> {
  if (!choice.picks.length) return { saved: [], error: null };
  let there: readonly Listed[];
  try {
    there = await goals.list();
  } catch (error) {
    return { saved: [], error };
  }
  const missing = stillToSave(choice, there.map(({ title }) => title));
  const saved = choice.picks.filter((title) => !missing.includes(title));
  for (const title of missing) {
    try {
      await goals.create(goalOf(title));
    } catch (error) {
      return { saved, error };
    }
    saved.push(title);
  }
  try {
    for (const { id } of copiesOf(choice.picks, await goals.list())) await goals.remove(id);
  } catch {
    // All are saved. A copy, if there is one, can be taken away in Plans.
  }
  return { saved, error: null };
}

/** What stands over the button when something was not saved. */
export function failureText({ saved, picked, isOffline }: { saved: number; picked: number; isOffline: boolean }): string {
  if (saved > 0) return `${saved} of ${picked} are saved. Try again for the rest.`;
  return `${isOffline ? 'No internet, so they are' : 'They are'} not saved yet. Your picks stay here.`;
}

export const startText = (picked: number, hasFailed: boolean): string =>
  (hasFailed && picked ? 'Try again' : picked ? `Start with ${picked} ${picked === 1 ? 'goal' : 'goals'}` : 'Go to Today');
