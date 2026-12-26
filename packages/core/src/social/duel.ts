/**
 * Friends compare one line each and nothing else, and only over days that are over for all of them.
 * Today would show when someone checks in, and lines of unequal length would show whose day it is. The Momentum Index grows with
 * the number and priority of someone's goals, so it would favour whoever tracks
 * most. The duel line measures the same outcomes against that person's own load:
 * a day with everything done adds 10, a day with everything missed takes 10.
 */
import { addDays, getDateKeysInRange, getPeriodKeyForCadence, getPeriodStartDateKey } from '../periods';
import { computeMomentumAndScores } from '../scoring';
import type { CheckIn, Goal } from '../types';

export const DUEL_BASELINE = 100;
export const DUEL_DAY_POINTS = 10;
export const DUEL_RANGES = ['week', 'last_week', '30d'] as const;
export type DuelRange = (typeof DUEL_RANGES)[number];

export interface DuelLine {
  /** One whole number per finished day from the start of the range. Never says what was done. */
  points: number[];
  /** Share of the priority due that was earned, 0 to 100, or null when nothing was due. */
  percent: number | null;
}

/**
 * The finished days of a range. The caller's date only chooses the week, Monday to Sunday;
 * `lastFinished` is the last day that is over for everyone compared, and 30 days end there. While
 * no day of a week is over, `endDateKey` is the day before `startDateKey`.
 */
export function duelDates(range: DuelRange, todayDateKey: string, lastFinished: string): { startDateKey: string; endDateKey: string } {
  if (range === '30d') return { startDateKey: addDays(lastFinished, -29), endDateKey: lastFinished };
  const monday = getPeriodStartDateKey(getPeriodKeyForCadence(todayDateKey, 'weekly'), 'weekly');
  const startDateKey = range === 'week' ? monday : addDays(monday, -7);
  const [before, sunday] = [addDays(startDateKey, -1), addDays(startDateKey, 6)];
  return { startDateKey, endDateKey: lastFinished < before ? before : lastFinished > sunday ? sunday : lastFinished };
}

/** One person's line from `startDateKey` through `endDateKey`, which must be over for them. */
export function computeDuelLine({ goals, checkIns, startDateKey, endDateKey }: {
  goals: readonly Goal[];
  checkIns: readonly CheckIn[];
  startDateKey: string;
  endDateKey: string;
}): DuelLine {
  if (endDateKey < startDateKey) return { points: [], percent: null };
  const scored = computeMomentumAndScores({
    goals, checkIns, startDateKey, endDateKey, range: 'all', dailyAxis: true, todayDateKey: addDays(endDateKey, 1),
  }).points;

  let level = DUEL_BASELINE;
  let earned = 0;
  let total = 0;
  const points = scored.map(({ delta, earnedWeight, totalWeight }) => {
    if (totalWeight > 0) level += (DUEL_DAY_POINTS * delta) / totalWeight;
    earned += earnedWeight;
    total += totalWeight;
    return Math.round(level);
  });
  return { points, percent: total > 0 ? Math.round((earned * 100) / total) : null };
}

/** The line's last value, or the baseline before it has any. */
export function duelScore(line: Pick<DuelLine, 'points'>): number {
  return line.points[line.points.length - 1] ?? DUEL_BASELINE;
}

/** Highest first. Equal scores share a rank; ties keep the given order. */
export function rankDuel<Player extends Pick<DuelLine, 'points'>>(players: readonly Player[]): Array<Player & { rank: number; score: number }> {
  const sorted = players
    .map((player) => ({ ...player, score: duelScore(player) }))
    .sort((a, b) => b.score - a.score);
  return sorted.map((player) => ({ ...player, rank: 1 + sorted.filter((other) => other.score > player.score).length }));
}

/** Every date in the range, for the chart's axis. */
export function duelDateKeys(startDateKey: string, endDateKey: string): string[] {
  const days = Math.round((Date.parse(endDateKey) - Date.parse(startDateKey)) / 86_400_000) + 1;
  return days > 0 ? getDateKeysInRange(endDateKey, days) : [];
}
