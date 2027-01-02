/** What the top of Nutrition shows: the day against its goal, the week as shapes, and the macro tanks. Free of React Native, so it runs under `node --test`. */
import { addDays, getIsoWeekKey, getPeriodStartDateKey } from '@progress-graph/core';

import type { HexColor, Palette, ThemeMode } from './palette.ts';
import { mix } from './tint.ts';
import type { Tint } from './tint.ts';

/** The name tag of food: cover, tanks, Add food and the calories graph. */
export const FOOD = '#3F7D5C';

const part = (amount: number, goal: number) => (goal > 0 ? Math.max(0, Math.min(1, amount / goal)) : amount > 0 ? 1 : 0);

/** From here on a day that is not over counts as full. */
const FULL = 0.97;

export interface Against {
  /** What is left, or how much it is over, in whole units. */
  gap: number;
  over: boolean;
  /** From 0 to 1, for a badge or tank. */
  level: number;
  /** Can pass 100. */
  percent: number;
  /** The goal is reached and not passed. */
  full: boolean;
}

/** An amount against its goal. Judged in the whole numbers that are shown, so "0 over" never appears. */
export function against(amount: number, goal: number): Against {
  const gap = Math.round(goal) - Math.round(amount);
  const over = gap < 0;
  return {
    gap: Math.abs(gap),
    over,
    level: part(amount, goal),
    percent: goal > 0 ? Math.round((amount * 100) / goal) : 0,
    full: !over && amount > 0 && amount >= goal * FULL,
  };
}

// ---- The week ----

export const mondayOf = (dateKey: string) => getPeriodStartDateKey(getIsoWeekKey(dateKey), 'weekly');

/** The year of a date, when it is so long ago that its day and month alone could mislead: "" or ", 2025". */
export const yearOf = (dateKey: string, today: string) => (dateKey > addDays(today, -300) ? '' : `, ${dateKey.slice(0, 4)}`);

/** Still to come, nothing eaten, the goal kept on a day that is over, more than the goal, or today so far. */
export type DayState = 'ahead' | 'nothing' | 'kept' | 'over' | 'going';

export interface WeekDay {
  dateKey: string;
  state: DayState;
  /** What was eaten; null for a day to come and while it is not known. */
  calories: number | null;
  level: number;
}

/** Monday to Sunday of the week of `dateKey`. `eaten` gives a day's calories, or undefined while they are not known. */
export function weekOf(dateKey: string, today: string, goal: number, eaten: (dateKey: string) => number | undefined): WeekDay[] {
  const monday = mondayOf(dateKey);
  return Array.from({ length: 7 }, (_, index) => {
    const key = addDays(monday, index);
    const calories = key > today ? null : (eaten(key) ?? null);
    const { over, level } = against(calories ?? 0, goal);
    const state: DayState = key > today ? 'ahead' : over ? 'over' : key === today ? 'going' : calories ? 'kept' : 'nothing';
    return { dateKey: key, state, calories, level };
  });
}

// ---- Calories by day, as the analytics give them ----

interface DayCalories {
  dateKey: string;
  calories: number;
}

/** A day's calories after food was added or deleted here, before the server counts it. Days outside the list stay out. */
export function addCalories<Day extends DayCalories>(days: readonly Day[], dateKey: string, change: number): Day[] {
  // Rounding away the dust of 0.1 + 0.2 - 0.3, which would count as food eaten.
  return days.map((day) => (day.dateKey === dateKey ? { ...day, calories: Math.max(0, Math.round((day.calories + change) * 100) / 100) } : day));
}

// ---- Colors ----

/** How much of the strong color the three tanks hold when empty, and what their level adds. */
const TANKS = [0.2, 0.12, 0.05];
const LEVEL = 0.3;

export interface TankLook {
  empty: HexColor;
  fill: HexColor;
  ink: HexColor;
}

/** Protein, carbs and fat: one family, each tank a little darker, with words that stay readable above and below the level. */
export const tankLooks = (tint: Tint, mode: ThemeMode, theme: Palette): TankLook[] =>
  TANKS.map((share) => {
    const empty = mix(tint.stage, tint.tone, share);
    return { empty, fill: mix(empty, tint.tone, LEVEL), ink: mode === 'dark' ? '#FFFFFF' : theme.ink };
  });

/** A day to come, or one without food, on the cover. */
export const faintOn = (tint: Tint, theme: Palette): HexColor => mix(tint.stage, theme.ink, 0.2);

// ---- Fitting a number ----

const WIDE = 0.55;
const NARROW = 0.26;

const emsOf = (text: string) => [...text].reduce((sum, sign) => sum + (/[.,/ ]/.test(sign) ? NARROW : WIDE), 0);

/** How much larger than asked the widest of some lines can be and still fit `room`; each line is its parts with their sizes. */
export const fitOf = (lines: ReadonlyArray<ReadonlyArray<{ text: string; size: number }>>, room: number): number =>
  room / Math.max(1, ...lines.map((parts) => parts.reduce((sum, { text, size }) => sum + emsOf(text) * size, 0)));

/** The size at which a number set in bold fits `room`, at most `most`. */
export function numberSize(text: string, room: number, most: number): number {
  return Math.min(most, Math.floor(room / Math.max(emsOf(text), WIDE)));
}
