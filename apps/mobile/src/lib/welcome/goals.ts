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

interface Goals {
  /** The titles of every goal the account has. */
  titles: () => Promise<string[]>;
  create: (goal: GoalInput) => Promise<unknown>;
}

export interface Saved {
  /** Picked goals that are in the account now. */
  saved: string[];
  /** What stopped the first one that is not. */
  error: unknown;
}

/**
 * Saves the picked goals one by one. The server cannot tell a second try from a second goal, so it is asked
 * first what is there: an answer lost on the way back then counts as saved. Stops at the first that fails.
 */
export async function savePicks(choice: Choice, goals: Goals): Promise<Saved> {
  let there: string[];
  try {
    there = choice.picks.length ? await goals.titles() : [];
  } catch (error) {
    return { saved: [], error };
  }
  const missing = stillToSave(choice, there);
  const saved = choice.picks.filter((title) => !missing.includes(title));
  for (const title of missing) {
    try {
      await goals.create(goalOf(title));
    } catch (error) {
      return { saved, error };
    }
    saved.push(title);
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
