/** What the Gym page shows besides the sets: the colors of the splits, the week, and what the week should add up to. Free of React Native, so it runs under `node --test`. */
import { addDays } from '@progress-graph/core';
import type { WeeklyVolumePoint, WorkoutVariation } from '@progress-graph/core';

import { scheduleSplits, splitKey } from '../features/gym/variations.ts';
import { daysApart } from './graph.ts';
import { WEEKDAY_NAMES, WEEK_ORDER, dayLabel, weekdayOf } from './workoutSchedule.ts';
import type { WeeklySchedule } from './workoutSchedule.ts';

/** Each split's color, in the order the week first names them. */
export const SPLIT_COLORS = ['#2F6F8F', '#6B5B95', '#3F7D5C', '#9A6B2F', '#5E6C84'] as const;

/** The color of every split of the week, by `splitKey`. The same split has the same color everywhere. */
export function splitColors(schedule: WeeklySchedule): ReadonlyMap<string, string> {
  return new Map(scheduleSplits(schedule).map((split, index) => [splitKey(split), SPLIT_COLORS[index % SPLIT_COLORS.length]]));
}

/** As much of a saved workout as the page's sums need. */
export interface TrainedDay {
  dateKey: string;
  title: string;
  variationId?: string | null;
  totalVolumeKg: number;
  workingSetsCount: number;
}

/** What a workout was trained as: its variation's split, else its title. */
export function splitOf(workout: Pick<TrainedDay, 'title' | 'variationId'>, variations: readonly WorkoutVariation[] = []): string {
  return variations.find((variation) => variation.id === workout.variationId)?.split ?? workout.title;
}

export interface WeekDay {
  dateKey: string;
  weekday: number;
  isToday: boolean;
  state: 'trained' | 'open' | 'rest';
  /** What was trained, else what is planned. */
  name: string;
  /** Null for the theme's own color. */
  color: string | null;
}

/** The week that runs, Monday first. Today counts as trained once `todayDone` says so. */
export function weekView(
  schedule: WeeklySchedule,
  workouts: readonly TrainedDay[],
  today: string,
  todayDone: boolean,
  variations?: readonly WorkoutVariation[],
): WeekDay[] {
  const colors = splitColors(schedule);
  const monday = addDays(today, -WEEK_ORDER.indexOf(weekdayOf(today) as (typeof WEEK_ORDER)[number]));
  return WEEK_ORDER.map((weekday, index) => {
    const dateKey = addDays(monday, index);
    const day = schedule[weekday];
    const planned = day.isRest ? null : dayLabel(day);
    const isToday = dateKey === today;
    const done = dateKey > today || (isToday && !todayDone) ? [] : workouts.filter((workout) => workout.dateKey === dateKey).map((workout) => splitOf(workout, variations));
    // The planned one, when more than one was trained that day.
    const trained = done.find((split) => planned !== null && splitKey(split) === splitKey(planned)) ?? done[0];
    const name = trained?.trim() || (done.length ? 'Workout' : planned ?? 'Rest');
    return { dateKey, weekday, isToday, state: done.length ? 'trained' : planned === null ? 'rest' : 'open', name, color: colors.get(splitKey(name)) ?? null };
  });
}

/** "today", "yesterday", "on Tuesday", and a date once that is more than six days ago. */
export function dayWord(dateKey: string, today: string, date: (dateKey: string) => string): string {
  const ago = daysApart(dateKey, today);
  return ago === 0 ? 'today' : ago === 1 ? 'yesterday' : ago > 1 && ago < 7 ? `on ${WEEKDAY_NAMES[weekdayOf(dateKey)]}` : `on ${date(dateKey)}`;
}

/** "Next: Legs, tomorrow", for a rest day; null when the whole week is rest. */
export function nextTraining(schedule: WeeklySchedule, today: string): string | null {
  for (let ahead = 1; ahead <= 7; ahead++) {
    const weekday = weekdayOf(addDays(today, ahead));
    if (!schedule[weekday].isRest) return `Next: ${dayLabel(schedule[weekday])}, ${ahead === 1 ? 'tomorrow' : WEEKDAY_NAMES[weekday]}`;
  }
  return null;
}

/**
 * The weeks with the one that runs counted from the workouts on the phone, so a set counts at once and
 * also offline. `complete` says that the list goes back far enough to hold all of the week.
 */
export function withThisWeek(weeks: readonly WeeklyVolumePoint[], workouts: readonly TrainedDay[], listLimit: number): WeeklyVolumePoint[] {
  const week = weeks.at(-1);
  if (!week) return [];
  const complete = workouts.length < listLimit || workouts.some((workout) => workout.dateKey < week.weekStartDateKey);
  if (!complete) return [...weeks];
  const own = workouts.filter((workout) => workout.dateKey >= week.weekStartDateKey && workout.dateKey <= addDays(week.weekStartDateKey, 6));
  return [
    ...weeks.slice(0, -1),
    {
      ...week,
      totalVolumeKg: own.reduce((sum, workout) => sum + workout.totalVolumeKg, 0),
      sessionCount: own.length,
      totalSets: own.reduce((sum, workout) => sum + workout.workingSetsCount, 0),
    },
  ];
}

/**
 * What the week should come to: what is lifted so far and, for every training day still ahead, what that
 * split came to the last time. Null when nothing is ahead or none of it was ever trained.
 */
export function weekForecast(
  schedule: WeeklySchedule,
  workouts: readonly TrainedDay[],
  today: string,
  /** Kilograms of the week so far. */
  soFar: number,
  todayDone: boolean,
  variations?: readonly WorkoutVariation[],
): number | null {
  const days = weekView(schedule, workouts, today, todayDone, variations);
  const before = workouts.filter((workout) => workout.dateKey < today).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const lastTime = (split: string) => before.find((workout) => splitKey(splitOf(workout, variations)) === splitKey(split) && workout.totalVolumeKg > 0)?.totalVolumeKg ?? 0;
  const ahead = days
    .filter((day) => day.state === 'open' && day.dateKey >= today)
    .reduce((sum, day) => {
      const already = day.isToday
        ? workouts.filter((workout) => workout.dateKey === today && splitKey(splitOf(workout, variations)) === splitKey(day.name)).reduce((total, workout) => total + workout.totalVolumeKg, 0)
        : 0;
      return sum + Math.max(0, lastTime(day.name) - already);
    }, 0);
  return ahead > 0 ? soFar + ahead : null;
}
