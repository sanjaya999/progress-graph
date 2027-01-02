/**
 * What the Analytics page says: the three facts under the map, one chosen day or week, how it went,
 * the weekdays, and what was written. Everything is counted from the points of `api.analytics`, one
 * for each day. Free of React Native, so it runs under `node --test`.
 */
import { addDays, displayWeight, weightedRate } from '@progress-graph/core';
import type { CadenceBreakdown, DailyNote, MomentumPoint, OutcomeDistribution, WeekdayPatternPoint, WeightUnit } from '@progress-graph/core';

import { fullDate, shortDate } from './format.ts';
import { buildBarGraph, cardBox } from './graph.ts';
import type { BarGraph } from './graph.ts';
import { mondayOf, yearOf } from './nutritionView.ts';
import { formatAmount, formatNumber } from './numbers.ts';

/** How many days the map shows. */
export const MAP_DAYS = 90;
/** The server sends no more than the latest of what was written. */
const MOST_NOTES = 14;

// ---- Words for numbers ----

/** "86%", and "—" for nothing scored. 100% is only said when nothing is missing. */
export const percentText = (rate: number | null) => (rate === null ? '—' : `${rate >= 100 ? 100 : Math.min(99, Math.round(rate))}%`);
export const isPerfect = (rate: number | null) => rate !== null && rate >= 100;

/** "+27", "−12", "0": points as whole numbers. */
export function signedCount(value: number): string {
  const whole = Math.round(value);
  return whole === 0 ? '0' : `${whole > 0 ? '+' : '−'}${formatNumber(Math.abs(whole))}`;
}
const counted = (count: number, one: string) => `${formatNumber(count)} ${one}${count === 1 ? '' : 's'}`;
export const pointsText = (value: number) => `${signedCount(value)} ${Math.abs(Math.round(value)) === 1 ? 'point' : 'points'}`;

const meanOf = (values: readonly number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const ratesOf = (points: readonly MomentumPoint[]) => points.flatMap((point) => (point.completionRate === null ? [] : [point.completionRate]));

// ---- The three facts ----

export interface Fact {
  name: string;
  value: string;
  sub: string;
}

/** `days` are those of the map, oldest first. `streak` is null while it loads. */
export function factsOf(days: readonly MomentumPoint[], streak: { current: number; best: number } | null): Fact[] {
  const rates = ratesOf(days);
  const average = meanOf(rates);
  const lately = meanOf(ratesOf(days.slice(-30)));
  const before = meanOf(ratesOf(days.slice(-60, -30)));
  const change = lately === null || before === null ? null : Math.round(lately) - Math.round(before);
  return [
    {
      name: 'Average',
      value: percentText(average),
      sub: average === null ? 'no score yet' : change === null ? `from ${counted(rates.length, 'day')}` : change === 0 ? 'no change' : `${signedCount(change)} this month`,
    },
    {
      name: 'Streak',
      value: streak ? counted(streak.current, 'day') : '—',
      sub: !streak ? ' ' : streak.best === 0 ? 'none yet' : streak.current >= streak.best ? 'your best yet' : `best was ${formatNumber(streak.best)}`,
    },
    { name: 'Perfect days', value: formatNumber(rates.filter(isPerfect).length), sub: `in ${days.length} days` },
  ];
}

// ---- One day or week ----

export interface Period {
  mode: 'day' | 'week';
  dateKey: string;
}

export interface Bounds {
  start: string;
  end: string;
  /** The date to ask the server about it. */
  asOf: string;
}

export function periodBounds({ mode, dateKey }: Period, today: string): Bounds {
  const start = mode === 'week' ? mondayOf(dateKey) : dateKey;
  const end = mode === 'week' ? addDays(start, 6) : dateKey;
  // The server treats its anchor date as still open, so anchor one day past a
  // finished period to have unlogged goals on its last day scored as missed.
  const after = addDays(end, 1);
  return { start, end, asOf: after < today ? after : today };
}

/** "Today", "Sunday, Dec 20", "This week", "Dec 14 to Dec 20"; with the year when it is long ago. */
export function periodName(period: Period, today: string): string {
  const { start, end } = periodBounds(period, today);
  if (period.mode === 'day') return start === today ? 'Today' : `${fullDate(start)}${yearOf(start, today)}`;
  return mondayOf(today) === start ? 'This week' : `${shortDate(start)} to ${shortDate(end)}${yearOf(end, today)}`;
}

const within = (dateKey: string, { start, end }: Bounds) => dateKey >= start && dateKey <= end;

/** Whether an answer that holds these days and notes knows all there is to say about the period. */
export function knows(answer: { points: readonly MomentumPoint[]; dailyNotes: readonly DailyNote[] }, { start }: Bounds): { days: boolean; notes: boolean } {
  const days = (answer.points[0]?.periodKey ?? '~') <= start;
  const { dailyNotes } = answer;
  // The notes come newest first. With fewer than the most there are no older ones in those days.
  return { days, notes: days && (dailyNotes.length < MOST_NOTES || dailyNotes[dailyNotes.length - 1].dateKey <= start) };
}

export interface Figures {
  /** Null when nothing was scored. */
  score: number | null;
  points: number;
  done: number;
  semi: number;
  missed: number;
  /** Not answered yet, which only today and the weeks and months that run have. */
  open: number;
  /** Each day of it up to today. */
  days: Array<{ dateKey: string; score: number | null }>;
}

export function figuresOf(points: readonly MomentumPoint[], bounds: Bounds): Figures {
  const days = points.filter((point) => within(point.periodKey, bounds));
  const total = (of: (point: MomentumPoint) => number) => days.reduce((sum, point) => sum + of(point), 0);
  return {
    score: weightedRate(days),
    points: total((point) => point.delta),
    done: total((point) => point.doneCount),
    semi: total((point) => point.semiDoneCount),
    missed: total((point) => point.notDoneCount),
    open: total((point) => point.pendingCount),
    days: days.map((point) => ({ dateKey: point.periodKey, score: point.completionRate })),
  };
}

/** "1,927 kcal, 73.3 kg"; for a week the average of the days with food, and its last weigh-in. Empty without either. */
export function bodyText(
  answer: { nutritionTrend: ReadonlyArray<{ dateKey: string; calories: number }>; weightSeries: ReadonlyArray<{ dateKey: string; weightKg: number }> },
  mode: Period['mode'],
  bounds: Bounds,
  unit: WeightUnit,
): string {
  const calories = meanOf(answer.nutritionTrend.filter((day) => day.calories > 0 && within(day.dateKey, bounds)).map((day) => day.calories));
  const weight = answer.weightSeries.filter((day) => within(day.dateKey, bounds)).at(-1);
  return [
    calories === null ? null : `${mode === 'week' ? 'Average ' : ''}${formatNumber(Math.round(calories))} kcal`,
    weight ? `${formatAmount(displayWeight(weight.weightKg, unit))} ${unit}` : null,
  ].filter(Boolean).join(', ');
}

// ---- In your words ----

export interface Written {
  dateKey: string;
  text: string;
  thanks: string;
  /** The score of its day; null when nothing was scored or the day is not among the points. */
  score: number | null;
}

/** Reflections and gratitude with something in them, newest first. */
export function writtenOf(notes: readonly DailyNote[], points: readonly MomentumPoint[], bounds?: Bounds): Written[] {
  const scores = new Map(points.map((point) => [point.periodKey, point.completionRate]));
  return notes.flatMap(({ dateKey, content, gratitude }) => {
    const [text, thanks] = [content.trim(), (gratitude ?? '').trim()];
    if ((!text && !thanks) || (bounds && !within(dateKey, bounds))) return [];
    return [{ dateKey, text, thanks, score: scores.get(dateKey) ?? null }];
  });
}

// ---- How it went ----

/** Whole percents that add up to 100: what rounding leaves over goes to the largest remainders. All 0 for nothing. */
export function wholeShares(parts: readonly number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0);
  if (total <= 0) return parts.map(() => 0);
  const exact = parts.map((part) => (part * 100) / total);
  const whole = exact.map(Math.floor);
  const order = exact.map((value, index) => ({ index, left: value - whole[index] })).sort((a, b) => b.left - a.left);
  const missing = 100 - whole.reduce((sum, value) => sum + value, 0);
  for (const { index } of order.slice(0, missing)) whole[index]++;
  return whole;
}

/** Done, semi and missed as shares of the weight that was scored; null when nothing was. */
export function outcomesOf(outcomes: OutcomeDistribution | undefined): { done: number; semi: number; missed: number } | null {
  if (!outcomes || outcomes.doneCount + outcomes.semiDoneCount + outcomes.notDoneCount === 0) return null;
  const [done, semi, missed] = wholeShares([outcomes.doneWeight, outcomes.semiDoneWeight, outcomes.notDoneWeight]);
  return { done, semi, missed };
}

/** "212 done, 9 semi, 27 missed, 3 open, +558 points" */
export const countsText = (data: CadenceBreakdown) =>
  [
    `${formatNumber(data.doneCount)} done`,
    `${formatNumber(data.semiDoneCount)} semi`,
    `${formatNumber(data.notDoneCount)} missed`,
    data.pendingCount ? `${formatNumber(data.pendingCount)} open` : null,
    pointsText(data.delta),
  ].filter(Boolean).join(', ');

// ---- Weekdays ----

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface Weekdays {
  /** Monday first. */
  days: Array<{ name: string; score: number | null; samples: number }>;
  /** Places in `days`. */
  best: number;
  hardest: number;
  average: number;
  /** The day on which most points are left behind each time, against everything done; null when none are. */
  costs: { name: string; points: number } | null;
}

/** Null when nothing was scored. `points` are the days of the range. */
export function weekdaysOf(pattern: readonly WeekdayPatternPoint[], points: readonly MomentumPoint[]): Weekdays | null {
  const average = meanOf(ratesOf(points));
  if (average === null) return null;
  const days = pattern.map(({ weekday, avgCompletionRate, sampleDays }) => ({ name: WEEKDAYS[weekday], score: avgCompletionRate, samples: sampleDays }));
  const scored = days.flatMap((day, index) => (day.score === null ? [] : [{ index, score: day.score }]));
  const best = scored.reduce((top, day) => (day.score > top.score ? day : top));
  const hardest = scored.reduce((low, day) => (day.score < low.score ? day : low));

  // Done gives a goal's weight, semi nothing and missed takes it away, so this is what was left behind.
  const lost = WEEKDAYS.map(() => ({ points: 0, days: 0 }));
  for (const point of points) {
    if (point.completionRate === null) continue;
    const day = lost[new Date(`${point.periodKey}T00:00:00Z`).getUTCDay()];
    day.points += point.totalWeight - point.delta;
    day.days++;
  }
  const costs = lost.map((day, weekday) => ({ name: WEEKDAYS[weekday], points: day.days ? Math.round(day.points / day.days) : 0 }));
  const most = costs.reduce((top, day) => (day.points > top.points ? day : top));
  return { days, best: best.index, hardest: hardest.index, average, costs: most.points > 0 ? most : null };
}

/** The big number of the weekdays; `at` is the day under the finger, null for the best. */
export function weekdayHeadline({ days, best, hardest, average }: Weekdays, at: number | null): { figure: string; unit: string; beside: string } {
  const index = at ?? best;
  const { name, score, samples } = days[index];
  const unit = at === null ? name : `${name}, ${counted(samples, 'day')}`;
  if (score === null) return { figure: '—', unit: name, beside: 'nothing scored' };
  const same = days[best].score === days[hardest].score;
  const change = Math.round(score) - Math.round(average);
  const beside =
    same ? (days.filter((day) => day.score !== null).length === 1 ? 'the only day so far' : 'the same every day')
    : index === best ? 'your best day'
    : index === hardest ? 'your hardest day'
    : change === 0 ? 'your average'
    : `${signedCount(change)} against your average`;
  return { figure: percentText(score), unit, beside };
}

/** The plot of the weekdays: always the whole way to 100%. */
export const weekdayGraph = ({ days, average }: Weekdays, width: number): BarGraph =>
  buildBarGraph({
    box: cardBox(width, { top: 134, bottom: 324 }),
    values: days.map((day) => day.score ?? 0),
    target: average,
    high: 100,
    steps: [25],
    stops: days.map((_, index) => index),
    posts: false,
    bar: { gap: 5, round: 10 },
  });
