/**
 * Steps this week, among friends and among everyone. A phone sends its own step counter's total for each
 * local day. What others receive is one number for the whole week, never a day or a time.
 */
import { z } from 'zod';
import { addDays, getPeriodKeyForCadence, getPeriodStartDateKey } from '../periods';
import type { SocialPerson } from './types';

export const STEP_BOARD_LIMITS = {
  /** More than anyone walks in a day. */
  daySteps: 100_000,
  /** This week and last week. */
  days: 14,
  /** How many of everyone are listed. */
  global: 50,
  /** Once this many people reported someone, strangers see `HIDDEN_STEP_NAME`. */
  reportsToHide: 3,
  /** Older totals are deleted. */
  keepDays: 35,
} as const;

/** Everything another person ever receives about someone's steps. Do not add fields. */
export interface StepBoardRow {
  person: SocialPerson;
  steps: number;
  /** Equal steps share a rank, and the next rank skips: 1, 1, 3. */
  rank: number;
}

export interface StepBoard {
  /** Without it both lists are empty. */
  joined: boolean;
  thisWeek: StepBoardRow[];
  lastWeek: StepBoardRow[];
}

/**
 * A row of everyone's list. `person` is there for the caller and their friends only. Of anyone else
 * it has `publicStepName` and nothing to find them by. Do not add fields.
 */
export interface GlobalStepRow {
  name: string;
  person: SocialPerson | null;
  isMe: boolean;
  steps: number;
  rank: number;
  /** For reporting this stranger's name. It says nothing about them, differs in every answer and works for the reader only. */
  report?: string;
}

export interface GlobalStepBoard {
  /** Whether the caller is on it. Without that both lists are empty. */
  isShown: boolean;
  /** The first `STEP_BOARD_LIMITS.global` people, and the caller when they are further down. */
  thisWeek: GlobalStepRow[];
  lastWeek: GlobalStepRow[];
}

export const HIDDEN_STEP_NAME = 'Someone';

/** What strangers see of a name: "Mira S." */
export function publicStepName(name: string): string {
  const [first = '', ...rest] = name.trim().split(/\s+/);
  const initial = [...(rest.at(-1) ?? '')][0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

/** `dateKey` is the caller's local day. */
export const stepBoardQuerySchema = z.strictObject({ dateKey: z.iso.date(), scope: z.enum(['friends', 'global']).optional() });
/**
 * `global`: on or off the list of everyone. `auto`: the app takes part by itself, which changes
 * nothing for someone who turned that, or the whole thing, off.
 */
export const stepBoardJoinSchema = z.strictObject({ dateKey: z.iso.date(), auto: z.boolean().optional(), global: z.boolean().optional() });
/** Steps by local day. A day whose steps are not known is left out, not sent as 0. */
export const stepBoardDaysSchema = z.strictObject({
  days: z.record(z.iso.date(), z.number().int().min(0).max(STEP_BOARD_LIMITS.daySteps))
    .refine((days) => {
      const { length } = Object.keys(days);
      return length >= 1 && length <= STEP_BOARD_LIMITS.days;
    }, `Send 1 to ${STEP_BOARD_LIMITS.days} days`),
});

export interface StepWeek {
  monday: string;
  sunday: string;
}

/** Monday to Sunday around `todayDateKey`, and the week before it. */
export function stepBoardWeeks(todayDateKey: string): { thisWeek: StepWeek; lastWeek: StepWeek } {
  const monday = getPeriodStartDateKey(getPeriodKeyForCadence(todayDateKey, 'weekly'), 'weekly');
  return {
    thisWeek: { monday, sunday: addDays(monday, 6) },
    lastWeek: { monday: addDays(monday, -7), sunday: addDays(monday, -1) },
  };
}

/**
 * The days a phone sends out of everything its counter kept: last week's Monday through today.
 * Days without a count are missing, not 0.
 */
export function stepBoardDays(counted: Readonly<Record<string, number>>, todayDateKey: string): Record<string, number> {
  const { monday } = stepBoardWeeks(todayDateKey).lastWeek;
  const days: Record<string, number> = {};
  for (const [dateKey, steps] of Object.entries(counted)) {
    if (dateKey < monday || dateKey > todayDateKey || !Number.isFinite(steps) || steps <= 0) continue;
    days[dateKey] = Math.min(STEP_BOARD_LIMITS.daySteps, Math.floor(steps));
  }
  return days;
}

/** Most steps first; people with equal steps are in the order of their names. */
export function rankSteps<Row extends { person: Pick<SocialPerson, 'id' | 'name'>; steps: number }>(rows: readonly Row[]): Array<Row & { rank: number }> {
  return [...rows]
    .sort((a, b) => b.steps - a.steps || a.person.name.localeCompare(b.person.name) || (a.person.id < b.person.id ? -1 : 1))
    .map((row, _, sorted) => ({ ...row, rank: 1 + sorted.filter((other) => other.steps > row.steps).length }));
}
