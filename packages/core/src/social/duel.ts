/**
 * Friends compare one line each and nothing else. The Momentum Index grows with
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
  /** One value per date from the start of the range, to one decimal. Never says what was done. */
  points: number[];
  /** Share of the priority due that was earned, 0 to 100, or null when nothing was due. */
  percent: number | null;
}

/** Monday to Sunday for weeks. The end is today for a range still running. */
export function duelDates(range: DuelRange, todayDateKey: string): { startDateKey: string; endDateKey: string } {
  if (range === '30d') return { startDateKey: addDays(todayDateKey, -29), endDateKey: todayDateKey };
  const monday = getPeriodStartDateKey(getPeriodKeyForCadence(todayDateKey, 'weekly'), 'weekly');
  return range === 'week'
    ? { startDateKey: monday, endDateKey: todayDateKey }
    : { startDateKey: addDays(monday, -7), endDateKey: addDays(monday, -1) };
}

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * One person's line. `todayDateKey` is that person's own date. An unfinished today counts what is
 * done against everything due, so one early check-in cannot win the day, and nothing still open
 * counts as missed.
 */
export function computeDuelLine({ goals, checkIns, startDateKey, endDateKey, todayDateKey }: {
  goals: readonly Goal[];
  checkIns: readonly CheckIn[];
  startDateKey: string;
  endDateKey: string;
  todayDateKey: string;
}): DuelLine {
  const end = endDateKey < todayDateKey ? endDateKey : todayDateKey;
  if (end < startDateKey) return { points: [], percent: null };
  const window = { goals, checkIns, startDateKey, endDateKey: end, range: 'all', dailyAxis: true } as const;
  const scored = computeMomentumAndScores({ ...window, todayDateKey }).points;
  // Scored as if today had ended, each day's weight is everything that was due on it.
  const due = computeMomentumAndScores({ ...window, todayDateKey: addDays(todayDateKey, 1) }).points;

  let level = DUEL_BASELINE;
  let earned = 0;
  let total = 0;
  const points = scored.map((point, index) => {
    const weight = Math.max(point.totalWeight, due[index]?.totalWeight ?? 0);
    if (weight > 0) level += (DUEL_DAY_POINTS * point.delta) / weight;
    earned += point.earnedWeight;
    total += weight;
    return round(level);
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
