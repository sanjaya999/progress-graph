/**
 * Who is shown the walkthrough, which pages it has, and where it was left. Free of React Native, so it
 * runs under `node --test`. When in doubt nobody is shown it: an account that is not surely new never is.
 */

export type PageId = 'goal' | 'gym' | 'food' | 'walk' | 'days' | 'friends' | 'rest' | 'truth' | 'start';

const ORDER: readonly PageId[] = ['goal', 'gym', 'food', 'walk', 'days', 'friends', 'rest', 'truth', 'start'];

export interface Edition {
  /** Walks, screen time and widgets are Android's. */
  isAndroid: boolean;
  /** Without an account there are no friends, chats, documents or other devices. */
  hasAccount: boolean;
  /** Opened again from Profile, without the goals to pick. */
  isAgain: boolean;
}

export const pagesOf = ({ isAndroid, hasAccount, isAgain }: Edition): PageId[] =>
  ORDER.filter((page) => !(page === 'walk' && !isAndroid) && !(page === 'friends' && !hasAccount) && !(page === 'start' && isAgain));

// ---- Who is new ----

/** How far the phone's clock may be from the server's. */
const CLOCK_SLACK_MS = 2 * 60_000;

/**
 * Whether the account was made by this very sign-in, which began at `startedAt` on this phone's clock.
 * Google's sign-in answers the same for old and new accounts, apart from `createdAt`.
 */
export function wasJustMade(createdAt: unknown, startedAt: number, now: number): boolean {
  const made = typeof createdAt === 'string' ? Date.parse(createdAt) : NaN;
  return made >= startedAt - CLOCK_SLACK_MS && made <= now + CLOCK_SLACK_MS;
}

// ---- Where it was left ----

/** Kept on the phone from the moment an account is made until its walkthrough is over, and by then gone. */
export interface WelcomeRecord {
  /** When it began, in milliseconds. */
  began: number;
  page: PageId;
  /** The titles of the goals picked, and of those somebody wrote. */
  picks: string[];
  own: string[];
  /** Picked goals the account already has. */
  saved: string[];
}

export const newRecord = (now: number): WelcomeRecord => ({ began: now, page: 'goal', picks: [], own: [], saved: [] });

/** One that was left longer ago stays closed: the person has long found their own way. */
const KEPT_MS = 7 * 86_400_000;

const titles = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);

/** What was left, if it can still be gone on with. */
export function readRecord(raw: unknown, now: number): WelcomeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const { began, page, picks, own, saved } = raw as Record<string, unknown>;
  if (typeof began !== 'number' || !(Math.abs(now - began) <= KEPT_MS)) return null;
  return { began, page: ORDER.find((one) => one === page) ?? 'goal', picks: titles(picks), own: titles(own), saved: titles(saved) };
}

/** The place of a page in `pages`, or of the nearest one before it if this edition does not have it. */
export function placeOf(page: PageId, pages: readonly PageId[]): number {
  for (let at = ORDER.indexOf(page); at >= 0; at--) {
    const place = pages.indexOf(ORDER[at]);
    if (place >= 0) return place;
  }
  return 0;
}
