/**
 * One-day goals ("Once"): goals like any other that count on a single day. Every day here is the
 * person's local day, passed in by the device.
 */
import { addDays, formatPeriodLabel, getPeriodKeyForCadence, parseDateKey } from './periods';
import type { Cadence, Goal } from './types';

/** What the form offers under "Repeat". */
export type Repeat = Cadence | 'once';

type Repeating = Pick<Goal, 'cadence' | 'onDate'>;

export const repeatOf = (goal: Repeating): Repeat => (goal.onDate ? 'once' : goal.cadence);

/** The period a check-in made on `dateKey` belongs to. A one-day goal only has its own day. */
export const goalPeriodKey = (goal: Repeating, dateKey: string): string =>
  goal.onDate ?? getPeriodKeyForCadence(dateKey, goal.cadence);

/** Whether a goal can still be done today or later. */
export const isOpenGoal = (goal: Pick<Goal, 'onDate' | 'archivedAt'>, today: string): boolean =>
  (goal.onDate ? goal.onDate >= today : !goal.archivedAt);

/**
 * A one-day goal starts and ends on its day, so scores, streaks and charts need no rule of their
 * own. Noon UTC, because both are read as dates.
 */
export function oneDaySpan(onDate: string): { createdAt: string; archivedAt: string } {
  const at = `${onDate}T12:00:00.000Z`;
  return { createdAt: at, archivedAt: at };
}

/**
 * One line that says what a repeat means. `days` is how many days an automatic goal counts per
 * period; null when the goals under one heading differ.
 */
export function repeatHint(repeat: Repeat, days: number | null = 1): string {
  switch (repeat) {
    case 'daily':
      return 'Every day';
    case 'weekly':
      return `${days === null ? 'Every week' : days > 1 ? `${days} days a week` : 'Once a week'}, Mon to Sun`;
    case 'monthly':
      return days === null ? 'Every month' : days > 1 ? `${days} days a month` : 'Once a month';
    case 'once':
      return 'One day only';
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Today", "Tomorrow", "Yesterday", "Wed, Dec 30" ahead, "Dec 24" behind; the year when it is not this one. */
export function goalDayLabel(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, 1)) return 'Tomorrow';
  if (dateKey === addDays(today, -1)) return 'Yesterday';
  const label = formatPeriodLabel(dateKey, 'daily');
  const day = dateKey.slice(0, 4) === today.slice(0, 4) ? label : `${label}, ${dateKey.slice(0, 4)}`;
  return dateKey > today ? `${WEEKDAYS[parseDateKey(dateKey).getDay()]}, ${day}` : day;
}

export interface OneDayGroup<G> {
  dateKey: string;
  label: string;
  goals: G[];
}

/** One-day goals by day: today and later first to last, and the days behind latest first. */
export function oneDayGroups<G extends Pick<Goal, 'onDate' | 'weight'>>(goals: readonly G[], today: string) {
  const days = new Map<string, G[]>();
  for (const goal of goals) if (goal.onDate) days.set(goal.onDate, [...(days.get(goal.onDate) ?? []), goal]);
  const groups = [...days].sort(([a], [b]) => a.localeCompare(b)).map(([dateKey, list]): OneDayGroup<G> => ({
    dateKey, label: goalDayLabel(dateKey, today), goals: list.sort((a, b) => b.weight - a.weight),
  }));
  return {
    upcoming: groups.filter(({ dateKey }) => dateKey >= today),
    past: groups.filter(({ dateKey }) => dateKey < today).reverse(),
  };
}
