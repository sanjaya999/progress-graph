/**
 * Steps this week, among friends who joined. A phone sends its own step counter's total for each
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

/** `dateKey` is the caller's local day. */
export const stepBoardQuerySchema = z.strictObject({ dateKey: z.iso.date() });
export const stepBoardJoinSchema = stepBoardQuerySchema;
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

/** The first `count` people, and the reader's own row when it is further down. */
export function stepBoardTop(rows: readonly StepBoardRow[], myId: string, count = 3): StepBoardRow[] {
  const top = rows.slice(0, count);
  const mine = rows.find(({ person }) => person.id === myId);
  return mine && !top.includes(mine) ? [...top, mine] : top;
}
