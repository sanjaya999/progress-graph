/**
 * The weekly training plan the Gym tab shows as "Today · Push". It syncs
 * through user preferences and is cached on the device per account; nothing
 * here touches React Native.
 */
import type { WeeklyWorkoutSchedule, WorkoutScheduleDay } from '@progress-graph/core';

/** A rest day keeps its label so toggling rest off brings the name back. */
export type ScheduleDay = WorkoutScheduleDay;

/** Seven days indexed like `Date.getDay()`: 0 is Sunday, 6 is Saturday. */
export type WeeklySchedule = WeeklyWorkoutSchedule;

export interface TodaySplit {
  weekday: number;
  label: string;
  isRest: boolean;
}

/** Monday first, as the week strip reads. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const MAX_SPLIT_LABEL = 40;
/** Shown for a training day whose name was left empty. */
export const DEFAULT_SPLIT_LABEL = 'Workout';

const REST: ScheduleDay = { label: '', isRest: true };
const train = (label: string): ScheduleDay => ({ label });

/** Listed Sunday first, like every schedule. */
export const SCHEDULE_TEMPLATES = [
  {
    id: 'ppl',
    name: 'Push / Pull / Legs',
    days: [REST, train('Push'), train('Pull'), train('Legs'), train('Push'), train('Pull'), train('Legs')],
  },
  {
    id: 'upper-lower',
    name: 'Upper / Lower',
    days: [REST, train('Upper'), train('Lower'), REST, train('Upper'), train('Lower'), REST],
  },
  {
    id: 'full-body',
    name: 'Full Body 3×',
    days: [REST, train('Full Body'), REST, train('Full Body'), REST, train('Full Body'), REST],
  },
  {
    id: 'five-day',
    name: '5-Day Split',
    days: [REST, train('Chest'), train('Back'), train('Legs'), train('Shoulders'), train('Arms'), REST],
  },
] as const satisfies ReadonlyArray<{ id: string; name: string; days: WeeklySchedule }>;

export type ScheduleTemplateId = (typeof SCHEDULE_TEMPLATES)[number]['id'];

/** Every day a rest day: the editor's starting point before a template is picked. */
export function emptySchedule(): ScheduleDay[] {
  return Array.from({ length: 7 }, () => ({ ...REST }));
}

/** The weekday of a `YYYY-MM-DD` key, independent of the device time zone. */
export function weekdayOf(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The training name to show for a day; empty names fall back to "Workout". */
export function dayLabel(day: ScheduleDay): string {
  return day.label.trim() || DEFAULT_SPLIT_LABEL;
}

export function todaySplit(schedule: WeeklySchedule, dateKey: string): TodaySplit {
  const weekday = weekdayOf(dateKey);
  const day = schedule[weekday];
  return day.isRest ? { weekday, label: 'Rest day', isRest: true } : { weekday, label: dayLabel(day), isRest: false };
}

/** The template a schedule still matches exactly, if any. */
export function matchTemplate(schedule: WeeklySchedule): ScheduleTemplateId | null {
  const same = (a: ScheduleDay, b: ScheduleDay) =>
    Boolean(a.isRest) === Boolean(b.isRest) && (a.isRest || a.label.trim() === b.label);
  return SCHEDULE_TEMPLATES.find((template) => template.days.every((day, index) => same(schedule[index], day)))?.id ?? null;
}

/** Labels trimmed and capped, ready to store. */
export function normalizeSchedule(schedule: WeeklySchedule): ScheduleDay[] {
  return schedule.map((day) => {
    const label = day.label.trim().slice(0, MAX_SPLIT_LABEL);
    return day.isRest ? { label, isRest: true } : { label };
  });
}

/** Stored JSON back to a schedule, or null when it is missing or malformed. */
export function parseSchedule(raw: unknown): ScheduleDay[] | null {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const days: ScheduleDay[] = [];
  for (const day of raw as unknown[]) {
    if (typeof day !== 'object' || day === null) return null;
    const { label, isRest } = day as Record<string, unknown>;
    if (typeof label !== 'string' || (isRest !== undefined && typeof isRest !== 'boolean')) return null;
    days.push(isRest ? { label, isRest: true } : { label });
  }
  return normalizeSchedule(days);
}
