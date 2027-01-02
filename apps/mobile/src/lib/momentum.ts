/**
 * The Momentum graph of Analytics: the index as on Today, the next big round number, and where the
 * last five weeks lead. Free of React Native, so it runs under `node --test`.
 */
import type { MomentumPoint } from '@progress-graph/core';

import { signedCount } from './analyticsView.ts';
import { buildLineGraph, cardBox, climbScale, daysApart, forecastOf, slopePerDay } from './graph.ts';
import type { GraphEntry, LineGraph } from './graph.ts';
import { formatNumber } from './numbers.ts';
import { gainLabel } from './todayGraph.ts';
import type { GraphRange } from './todayGraph.ts';

const count = (value: number) => formatNumber(Math.round(value));

/** A number beside the plot, which has room for five signs: "1,000", "15k". */
export const axisNumber = (value: number) => (Math.abs(value) < 10_000 ? count(value) : `${formatNumber(Math.round(value / 100) / 10, value % 1_000 ? 1 : 0)}k`);

// ---- The target ----

/** Where every range starts. */
const START = 100;
const GOALS = [250, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000];
/** A target this close is all but reached, so the next one is shown. */
const CLOSE = 1.04;

/** The next big round number: further off than Today's, which is always a few days away. Below the start, the way back to it. */
export function bigTarget(index: number): number {
  const least = Math.max(index, START / 2) * CLOSE;
  if (least <= START) return START;
  const step = least < 10_000 ? 1_000 : 5_000;
  return GOALS.find((goal) => goal > least) ?? (Math.floor(least / step) + 1) * step;
}

// ---- The pace ----

/** The pace is that of the last five weeks, and a date is only said for the next four months. */
const WINDOW = 35;
const WITHIN = 120;
const LEAST = 4;

/** Days on which something was scored. */
const scoredOnly = (points: readonly MomentumPoint[]) => points.filter((point) => point.completionRate !== null);

/** What a week adds at the pace of the last five; null before there are four scored days. */
export function weeklyPace(points: readonly MomentumPoint[], today: string): number | null {
  const recent = scoredOnly(points).filter((point) => daysApart(point.periodKey, today) <= WINDOW);
  const slope = recent.length < LEAST ? null : slopePerDay(recent.map((point) => ({ day: -daysApart(point.periodKey, today), value: point.index })));
  return slope === null ? null : slope * 7;
}

export function paceText(pace: number | null): string {
  if (pace === null) return 'A pace shows after 4 scored days';
  const whole = Math.round(pace);
  return whole === 0 ? 'Flat lately' : `About ${formatNumber(Math.abs(whole))} ${whole > 0 ? 'more' : 'less'} every week lately`;
}

// ---- The graph ----

const LEVEL_STEPS = [10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000];

export interface Momentum {
  graph: LineGraph;
  /** The index at each day, as Today has it for this range. */
  values: number[];
  target: number;
  /** When the last weeks' pace reaches the target; null when it does not in time. */
  reaches: string | null;
  /** What the last seven days added. */
  week: number;
  /** All there is began within those seven days. */
  fresh: boolean;
  pace: number | null;
}

/**
 * `points` are the days of the range, `recent` at least the last five weeks whatever the range, and
 * `unsent` what answers add that the server does not have yet.
 */
export function momentumOf({ points, recent, unsent, width }: { points: readonly MomentumPoint[]; recent: readonly MomentumPoint[]; unsent: number; width: number }): Momentum {
  const values = points.map((point) => point.index);
  values[values.length - 1] += unsent;
  const last = values[values.length - 1];
  const today = points[points.length - 1].periodKey;
  const target = bigTarget(last);

  // Every range starts again at 100, so the last weeks are moved to where this one ends.
  const shift = last - (recent[recent.length - 1]?.index ?? last);
  const scored = scoredOnly(recent);
  const entries: GraphEntry[] = scored.map((point) => ({ dateKey: point.periodKey, value: point.index + shift }));
  const forecast = forecastOf(entries, target, today, { within: WITHIN, window: WINDOW, least: LEAST });
  const reaches = forecast?.dateKey ?? null;

  return {
    values,
    target,
    reaches,
    week: recent.slice(-7).reduce((sum, point) => sum + point.delta, 0) + unsent,
    fresh: !scored.length || daysApart(scored[0].periodKey, today) < 7,
    pace: weeklyPace(recent, today),
    graph: buildLineGraph({
      box: cardBox(width), values, target,
      scale: climbScale(values, target, LEVEL_STEPS, 5.2),
      forecastDays: reaches ? daysApart(today, reaches) : null,
      stopGap: 52,
    }),
  };
}

/** How wide a letter of the sentence is, against its size. */
const LETTER = 0.49;

/** The words on the target's line, as many as fit beside its number. */
export function targetSentence({ target, values, reaches }: Pick<Momentum, 'target' | 'values' | 'reaches'>, dated: (dateKey: string) => string, room: number, size: number): string {
  const left = count(target - Math.round(values[values.length - 1]));
  const when = reaches ? `, around ${dated(reaches)}` : '';
  const ways = [`${left} more to reach ${count(target)}${when}`, `${left} more to ${count(target)}${when}`, `${left} more${when}`];
  return ways.find((words) => words.length * size * LETTER <= room) ?? ways[ways.length - 1];
}

/** The big number: the index now, or on the day under the finger. */
export function momentumHeadline(
  { values, week, fresh }: Pick<Momentum, 'values' | 'week' | 'fresh'>,
  points: readonly MomentumPoint[],
  at: number | null,
  dated: (dateKey: string) => string,
): { figure: string; unit: string; beside: string } {
  const point = at === null ? undefined : points[at];
  if (!point || at === null || at === values.length - 1) {
    const beside = fresh ? `${signedCount(week)} so far` : Math.round(week) === 0 ? 'same as last week' : `${signedCount(week)} since last week`;
    return { figure: count(values[values.length - 1]), unit: 'momentum', beside };
  }
  const beside = point.completionRate === null ? 'nothing scored' : point.delta === 0 ? 'no change that day' : `${signedCount(point.delta)} that day`;
  return { figure: count(values[at]), unit: dated(point.periodKey), beside };
}

/** "+558 in 30 days", as on Today. */
export function gainText(values: readonly number[], range: GraphRange): string {
  const gain = Math.round(values[values.length - 1]) - START;
  return gain === 0 ? `No change ${range === 'all' ? 'so far' : `in ${Number.parseInt(range, 10)} days`}` : gainLabel(gain, range, null, count);
}
