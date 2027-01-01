/**
 * Geometry of Today's ribbon: the graph, its paper, the next target and the small copy shown once
 * the ribbon is scrolled up. Free of React Native, so it runs under `node --test`.
 *
 * Coordinates are dp from the ribbon's top left, with a 32 dp status bar. The screen moves the
 * whole drawing by the difference to the phone's own.
 */
import { linePath } from './chartGeometry.ts';
import { buildLineGraph, climbScale } from './graph.ts';
import type { LineGraph } from './graph.ts';

/** The ribbon's height, and how much of it stays when it is scrolled up. */
export const RIBBON_HEIGHT = 500;
export const RIBBON_FOLDED = 112;
/** How far the ribbon travels before it stays. */
export const RIBBON_TRAVEL = RIBBON_HEIGHT - RIBBON_FOLDED;
export const RIBBON_STATUS_BAR = 32;

/** The band the curves are drawn in. */
export const PLOT_TOP = 196;
export const PLOT_BOTTOM = 420;
const PLOT_LEFT = 22;
/** Right of the plot: the numbers. */
const NUMBERS_WIDTH = 72;

export type GraphRange = '7d' | '30d' | '90d' | 'all';

/** The next round number above the index: close while it is low, further apart as it grows. */
export function nextTarget(index: number): number {
  const step = index < 400 ? 50 : index < 5_000 ? 100 : 500;
  return (Math.floor(index / step) + 1) * step;
}

const LEVEL_STEPS = [25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000];
const STOP_EVERY: Record<Exclude<GraphRange, 'all'>, number> = { '7d': 1, '30d': 7, '90d': 18 };

export interface GraphInput {
  /** The index at each day, oldest first. Never empty. */
  you: readonly number[];
  /** The days before this range, aligned by position; null where there was no history yet. */
  ghost: ReadonlyArray<number | null> | null;
  range: GraphRange;
  width: number;
}

export interface TodayGraph extends LineGraph {
  target: number;
  small: { line: string; area: string; ghost: string; head: { x: number; y: number } };
}

/** The small graph's box, in its own coordinates. */
export const SMALL = { width: 112, height: 56, left: 4, right: 106, top: 5, bottom: 51 } as const;

const round = (value: number) => Math.round(value * 10) / 10;

export function buildTodayGraph({ you, ghost, range, width }: GraphInput): TodayGraph {
  const count = you.length;
  const last = count - 1;
  const right = width - NUMBERS_WIDTH;
  const all = [...you, ...(ghost ?? []).filter((value): value is number => value !== null)];
  const target = nextTarget(you[last]);
  const scale = climbScale(all, target, LEVEL_STEPS, 6.5);
  const every = range === 'all' ? Math.max(1, Math.ceil(last / 5)) : STOP_EVERY[range];
  const stops: number[] = [];
  for (let index = last; index >= 0; index -= every) stops.push(index);

  const graph = buildLineGraph({
    box: { width, left: PLOT_LEFT, right, top: PLOT_TOP, bottom: PLOT_BOTTOM, numbers: right + 16 },
    values: you, ghost, scale, target, stops, stopGap: 0, rest: 0, sparse: true,
    dots: { every: count <= 31 ? 1 : Math.max(7, Math.round(count / 13)), size: count <= 7 ? 6 : count <= 31 ? 3.7 : 3.2 },
    stickWidth: count <= 7 ? 9 : count <= 31 ? 4 : 2,
  });

  const smallX = (index: number) =>
    count === 1 ? SMALL.right : SMALL.left + (index * (SMALL.right - SMALL.left)) / last;
  const smallY = (value: number) => SMALL.bottom - ((value - scale.low) / (scale.high - scale.low)) * (SMALL.bottom - SMALL.top);
  const small = (values: ReadonlyArray<number | null>) =>
    linePath(values, (index) => round(smallX(index)), (value) => round(smallY(value)));
  const smallLine = small(you);

  return {
    ...graph,
    target,
    // Its target is above today's index, so only the curve's start decides.
    targetSide: you[Math.floor(count / 5)] < (scale.low + scale.high) / 2 ? 'left' : 'right',
    small: {
      line: smallLine,
      area: count > 1 ? `${smallLine}V${SMALL.bottom}H${SMALL.left}Z` : '',
      ghost: ghost ? small(ghost) : '',
      head: { x: smallX(last), y: smallY(you[last]) },
    },
  };
}

/**
 * The ghost as it is raced. In the morning, with nothing answered today, its last day must not
 * count against you yet, so it waits at the day before.
 */
export function racedGhost(
  points: ReadonlyArray<{ index: number | null }>,
  comparedOffset: number,
  answeredToday: boolean,
): Array<number | null> {
  const values = points.map((point) => point.index);
  if (answeredToday) return values;
  return values.map((value, offset) => (offset > comparedOffset ? values[comparedOffset] : value));
}

/** "+58 in 30 days", "−12 since Nov 28", "+1,840 all time". */
export function gainLabel(gain: number, range: GraphRange, since: string | null, format: (value: number) => string): string {
  const amount = `${gain < 0 ? '−' : '+'}${format(Math.abs(gain))}`;
  if (range === 'all') return `${amount} all time`;
  return since ? `${amount} since ${since}` : `${amount} in ${Number.parseInt(range, 10)} days`;
}
