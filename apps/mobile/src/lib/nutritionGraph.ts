/**
 * The two graphs of Nutrition: calories and weight, each as its seven-day average with the single days
 * as dots. A day without food or without a weigh-in has no dot and never counts as 0. Free of React
 * Native, so it runs under `node --test`.
 */
import { addDays, displayWeight } from '@progress-graph/core';
import type { WeightPoint, WeightUnit } from '@progress-graph/core';

import { buildLineGraph, cardBox, daysApart, forecastOf, roundScale } from './graph.ts';
import type { Forecast, LineGraph } from './graph.ts';
import { formatAmount, formatNumber } from './numbers.ts';
import { goalProgress, weeklyRate } from './weightGoal.ts';
import type { WeightGoal } from './weightGoal.ts';

export type BodyRange = '30d' | '90d' | 'all';
const DAYS: Record<Exclude<BodyRange, 'all'>, number> = { '30d': 30, '90d': 90 };

/** A day with something in it: the day's own value, and the average of the seven days up to it. */
export interface DayPoint {
  dateKey: string;
  value: number;
  average: number;
}

/** What the recent days say, with the older ones of a longer answer before them. */
export function joined<Day extends { dateKey: string }>(recent: readonly Day[], all: readonly Day[] | null | undefined): Day[] {
  const first = recent[0]?.dateKey;
  return [...(all ?? []).filter((day) => !first || day.dateKey < first), ...recent];
}

/** The part of the points a range shows, counted back from the last of them. */
export function inRange(points: readonly DayPoint[], range: BodyRange): DayPoint[] {
  const last = points.at(-1);
  if (!last || range === 'all') return [...points];
  const from = addDays(last.dateKey, 1 - DAYS[range]);
  return points.filter((point) => point.dateKey >= from);
}

// ---- Calories ----

/** Days with food before today, whose day is not over yet. */
export function caloriePoints(days: ReadonlyArray<{ dateKey: string; calories: number }>, today: string): DayPoint[] {
  const eaten = days.filter((day) => day.calories > 0 && day.dateKey < today);
  let from = 0;
  return eaten.map(({ dateKey, calories }, index) => {
    const since = addDays(dateKey, -6);
    while (eaten[from].dateKey < since) from++;
    const week = eaten.slice(from, index + 1);
    return { dateKey, value: calories, average: week.reduce((sum, day) => sum + day.calories, 0) / week.length };
  });
}

/** The mean of the days with food among the seven that end on `end`, and how many there were; null without any. */
export function weekOfFood(points: readonly DayPoint[], end: string): { average: number; days: number } | null {
  const since = addDays(end, -6);
  const week = points.filter((point) => point.dateKey >= since && point.dateKey <= end);
  return week.length ? { average: week.reduce((sum, point) => sum + point.value, 0) / week.length, days: week.length } : null;
}

export interface Headline {
  figure: string;
  unit: string;
  beside: string;
}

/** A change smaller than this is no change. */
const SAME_KCAL = 20;
const signed = (value: number, text: string) => `${value > 0 ? '+' : '−'}${text}`;
const whole = (value: number) => formatNumber(Math.round(value));

/** `at` is the point under the finger; null for the last week. `dated` names a day, such as "Dec 13". */
export function calorieHeadline(points: readonly DayPoint[], at: number | null, goal: number, today: string, dated: (dateKey: string) => string): Headline {
  const picked = at === null ? undefined : points[at];
  if (picked) {
    const gap = Math.round(picked.value) - Math.round(goal);
    return {
      figure: whole(picked.value),
      unit: `kcal, ${dated(picked.dateKey)}`,
      beside: gap === 0 ? 'exactly your goal' : `${whole(Math.abs(gap))} ${gap > 0 ? 'over' : 'under'} your goal`,
    };
  }
  const last = points.at(-1);
  if (!last) return { figure: '—', unit: 'kcal a day', beside: 'No full day logged yet' };
  const yesterday = addDays(today, -1);
  const current = weekOfFood(points, yesterday);
  if (!current) return { figure: whole(last.average), unit: 'kcal a day, 7 days', beside: `up to ${dated(last.dateKey)}` };
  const before = weekOfFood(points, addDays(yesterday, -7));
  const change = before ? Math.round(current.average) - Math.round(before.average) : null;
  return {
    figure: whole(current.average),
    unit: 'kcal a day, this week',
    beside: change === null ? `${current.days} of 7 days logged` : Math.abs(change) < SAME_KCAL ? 'same as last week' : `${signed(change, whole(Math.abs(change)))} on last week`,
  };
}

const CALORIE_STEPS = [50, 100, 200, 250, 500, 1000, 2000, 5000];
/** Two lines closer than this cannot both have their words and number. */
const WORDS_APART = 24;

export interface CalorieGraph {
  graph: LineGraph;
  points: DayPoint[];
  values: number[];
  /** The line of what you burn stands on that of the goal, so the goal's words name both. */
  together: boolean;
}

/** `points` are those of the range. Null without any. */
export function calorieGraph(points: DayPoint[], { goal, burn, width }: { goal: number; burn: number | null; width: number }): CalorieGraph | null {
  if (!points.length) return null;
  const values = points.map((point) => point.average);
  const singles = points.map((point) => point.value);
  const input = {
    box: cardBox(width), values, singles,
    days: points.map((point) => daysApart(points[0].dateKey, point.dateKey)),
    scale: roundScale([...values, ...singles, goal, ...(burn === null ? [] : [burn])], CALORIE_STEPS),
    target: goal,
  };
  const graph = buildLineGraph({ ...input, second: burn });
  const together = burn !== null && Math.abs(graph.y(goal) - graph.y(burn)) < WORDS_APART;
  return { graph: together ? buildLineGraph(input) : graph, points, values, together };
}

// ---- Weight ----

/** The longest way ahead that still gets a date. */
const WITHIN_DAYS = 180;
const TREND_DAYS = 35;
const WEIGHT_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100];

export const weightPoints = (series: readonly WeightPoint[]): DayPoint[] =>
  series.map(({ dateKey, weightKg, movingAvg7d }) => ({ dateKey, value: weightKg, average: movingAvg7d }));

const tenth = (value: number) => Math.round(value * 10) / 10;
/** "72.8": the tenth stays while a finger runs along, so the number never jumps in width. */
const exact = (kg: number, unit: WeightUnit) => displayWeight(kg, unit).toFixed(1);
/** "70", "154.3": a weight in a sentence. */
export const weightWords = (kg: number, unit: WeightUnit) => formatAmount(displayWeight(kg, unit));

export function weightHeadline(points: readonly DayPoint[], at: number | null, unit: WeightUnit, dated: (dateKey: string) => string): Headline {
  const picked = at === null ? undefined : points[at];
  if (picked) return { figure: exact(picked.average, unit), unit: `${unit} average, ${dated(picked.dateKey)}`, beside: `weighed ${exact(picked.value, unit)}` };
  const last = points.at(-1);
  if (!last) return { figure: '—', unit, beside: 'No weigh-in yet' };
  const before = points.filter((point) => daysApart(point.dateKey, last.dateKey) >= 7).at(-1);
  const head = { figure: exact(last.average, unit), unit: `${unit}, 7-day average` };
  if (!before) return { ...head, beside: points.length === 1 ? 'first weigh-in' : `${points.length} weigh-ins so far` };
  // From the numbers as they are shown, so the change is the one that can be checked.
  const change = tenth(tenth(displayWeight(last.average, unit)) - tenth(displayWeight(before.average, unit)));
  const since = daysApart(before.dateKey, last.dateKey) < 14 ? 'last week' : dated(before.dateKey);
  return { ...head, beside: change === 0 ? `same as ${since === 'last week' ? since : `on ${since}`}` : `${signed(change, Math.abs(change).toFixed(1))} since ${since}` };
}

export interface Aim {
  forecast: Forecast | null;
  /** The sentence on the target's line. */
  sentence: string;
  /** How far along, from where, and the pace of the last weeks. */
  progress: string;
}

/** Where the weight stands against its target. `points` are the recent ones, whatever range is shown. */
export function weightAim(points: readonly DayPoint[], goal: WeightGoal, today: string, unit: WeightUnit, dated: (dateKey: string) => string): Aim {
  const from = `from ${weightWords(goal.startWeightKg, unit)} ${unit}`;
  const last = points.at(-1);
  if (!last) return { forecast: null, sentence: 'Your target', progress: from };
  const recent = points.filter((point) => daysApart(point.dateKey, today) <= TREND_DAYS);
  const { direction, reached, progressPercent } = goalProgress(goal, last.average);
  const left = Math.abs(goal.targetWeightKg - last.average);
  const shownLeft = tenth(displayWeight(left, unit));
  const there = reached || shownLeft === 0;
  const forecast = there || direction === 'maintain'
    ? null
    : forecastOf(recent.map((point) => ({ dateKey: point.dateKey, value: point.average })), goal.targetWeightKg, today, { within: WITHIN_DAYS, window: TREND_DAYS });

  const sentence = direction === 'maintain'
    ? there ? 'Holding your target' : `${formatAmount(shownLeft)} ${unit} off your target`
    : there ? 'Target reached' : `${formatAmount(shownLeft)} ${unit} to go${forecast ? `, around ${dated(forecast.dateKey)}` : ''}`;
  const percent = Math.round(there ? 100 : progressPercent);
  const rate = weeklyRate(recent.map((point) => ({ dateKey: point.dateKey, weightKg: point.value })));
  const pace = rate === null ? null : tenth(displayWeight(Math.abs(rate), unit));
  return {
    forecast,
    sentence,
    progress: [
      direction === 'maintain' ? null : percent ? `${percent}% ${from}` : from,
      pace === null || rate === null ? null : pace === 0 ? 'holding steady' : `${signed(rate, formatAmount(pace))} ${unit} a week`,
    ].filter(Boolean).join(' · '),
  };
}

export interface WeightGraph {
  graph: LineGraph;
  points: DayPoint[];
  /** In the unit shown. */
  values: number[];
}

/** `points` are those of the range. Null without any. */
export function weightGraph(
  points: DayPoint[],
  { targetKg, forecastDays, unit, width }: { targetKg: number | null; forecastDays: number | null; unit: WeightUnit; width: number },
): WeightGraph | null {
  if (!points.length) return null;
  const values = points.map((point) => displayWeight(point.average, unit));
  const singles = points.map((point) => displayWeight(point.value, unit));
  const target = targetKg === null ? null : displayWeight(targetKg, unit);
  return {
    points,
    values,
    graph: buildLineGraph({
      box: cardBox(width), values, singles, target, forecastDays,
      days: points.map((point) => daysApart(points[0].dateKey, point.dateKey)),
      scale: roundScale([...values, ...singles, ...(target === null ? [] : [target])], WEIGHT_STEPS),
    }),
  };
}
