/**
 * Geometry of Today's ribbon: the graph, its paper, the next target and the small copy shown once
 * the ribbon is scrolled up. Free of React Native, so it runs under `node --test`.
 *
 * Coordinates are dp from the ribbon's top left, with a 32 dp status bar. The screen moves the
 * whole drawing by the difference to the phone's own.
 */
import { linePath } from './chartGeometry.ts';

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
/** Half the height of a two-line tag such as "You 658". */
const TAG_HALF = 19;
const TAG_GAP = 42;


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

export interface TodayGraph {
  count: number;
  width: number;
  /** The plot's left and right ends. */
  left: number;
  right: number;
  /** Left edge of the numbers beside the plot. */
  numbers: number;
  target: number;
  x: (index: number) => number;
  y: (value: number) => number;
  /** Lines of the paper, and which carry a number. */
  levels: Array<{ value: number; y: number; labelled: boolean }>;
  stops: Array<{ index: number; x: number }>;
  /** The side of the target line that the curve leaves free. */
  targetSide: 'left' | 'right';
  paths: {
    paper: string;
    target: string;
    line: string;
    area: string;
    ghost: string;
    /** A stick per day between the curves, where you are ahead and where you are behind. */
    ahead: string;
    behind: string;
    dots: string;
  };
  stickWidth: number;
  small: { line: string; area: string; ghost: string; head: { x: number; y: number } };
}

/** The small graph's box, in its own coordinates. */
export const SMALL = { width: 112, height: 56, left: 4, right: 106, top: 5, bottom: 51 } as const;

const round = (value: number) => Math.round(value * 10) / 10;

function dotPath(x: number, y: number, r: number): string {
  return `M${round(x - r)} ${round(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

export function buildTodayGraph({ you, ghost, range, width }: GraphInput): TodayGraph {
  const count = you.length;
  const last = count - 1;
  const left = PLOT_LEFT;
  const right = width - NUMBERS_WIDTH;
  const all = [...you, ...(ghost ?? []).filter((value): value is number => value !== null)];
  const lowest = Math.min(...all);
  const target = nextTarget(you[last]);
  const top = Math.max(target, ...all);
  const step = LEVEL_STEPS.find((size) => (top - lowest) / size <= 6.5) ?? LEVEL_STEPS.at(-1)!;
  const low = Math.floor(lowest / step) * step;

  // A single day stands at the right, where today always is.
  const x = (index: number) => (count === 1 ? right : left + (index * (right - left)) / last);
  const y = (value: number) => PLOT_BOTTOM - ((value - low) / (top - low)) * (PLOT_BOTTOM - PLOT_TOP);

  const levelValues: number[] = [];
  for (let value = low; value <= top; value += step) levelValues.push(value);
  const levels = levelValues.map((value, index) => ({
    value,
    y: y(value),
    // With many lines every second one is enough. The target has its own number.
    labelled: (levelValues.length < 6 || (levelValues.length - 1 - index) % 2 === 0) && Math.abs(y(value) - y(target)) >= 15,
  }));

  const every = range === 'all' ? Math.max(1, Math.ceil(last / 5)) : STOP_EVERY[range];
  const stops: TodayGraph['stops'] = [];
  for (let index = last; index >= 0; index -= every) stops.push({ index, x: x(index) });

  const line = linePath(you, (index) => round(x(index)), (value) => round(y(value)));
  const sticks = (ahead: boolean) =>
    you
      .map((value, index) => {
        const other = ghost?.[index] ?? null;
        if (other === null || value >= other !== ahead || Math.abs(y(value) - y(other)) <= 1) return '';
        return `M${round(x(index))} ${round(y(value))}V${round(y(other))}`;
      })
      .join('');
  const dotEvery = count <= 31 ? 1 : Math.max(7, Math.round(count / 13));
  const dotSize = count <= 7 ? 6 : count <= 31 ? 3.7 : 3.2;

  const smallX = (index: number) =>
    count === 1 ? SMALL.right : SMALL.left + (index * (SMALL.right - SMALL.left)) / last;
  const smallY = (value: number) => SMALL.bottom - ((value - low) / (top - low)) * (SMALL.bottom - SMALL.top);
  const small = (values: ReadonlyArray<number | null>) =>
    linePath(values, (index) => round(smallX(index)), (value) => round(smallY(value)));
  const smallLine = small(you);

  // The curve climbs or falls across the plot, so the target's words go where it is further away.
  const early = you[Math.floor(count / 5)];

  return {
    count,
    width,
    left,
    right,
    numbers: width - NUMBERS_WIDTH + 16,
    target,
    x,
    y,
    levels,
    stops,
    targetSide: early < (low + top) / 2 ? 'left' : 'right',
    paths: {
      paper:
        levels.map((level) => `M0 ${round(level.y)}H${right + 8}`).join('') +
        stops.map((stop) => `M${round(stop.x)} ${PLOT_TOP - 8}V${PLOT_BOTTOM}`).join(''),
      target: `M0 ${round(y(target))}H${right + 8}`,
      line,
      area: count > 1 ? `${line}V${PLOT_BOTTOM}H${round(x(0))}Z` : '',
      ghost: ghost ? linePath(ghost, (index) => round(x(index)), (value) => round(y(value))) : '',
      ahead: ghost ? sticks(true) : '',
      behind: ghost ? sticks(false) : '',
      dots: you.map((value, index) => ((last - index) % dotEvery === 0 ? dotPath(x(index), y(value), dotSize) : '')).join(''),
    },
    stickWidth: count <= 7 ? 9 : count <= 31 ? 4 : 2,
    small: {
      line: smallLine,
      area: count > 1 ? `${smallLine}V${SMALL.bottom}H${SMALL.left}Z` : '',
      ghost: ghost ? small(ghost) : '',
      head: { x: smallX(last), y: smallY(you[last]) },
    },
  };
}

/** Tops of the "You" and "Ghost" tags at the curves' ends, pushed apart when they would touch. */
export function restingTags(graph: TodayGraph, you: number, ghost: number): { you: number; ghost: number } {
  let yours = graph.y(you) - TAG_HALF;
  let theirs = graph.y(ghost) - TAG_HALF;
  if (Math.abs(yours - theirs) >= TAG_GAP) return { you: yours, ghost: theirs };
  const middle = (yours + theirs) / 2;
  const half = you >= ghost ? TAG_GAP / 2 : -TAG_GAP / 2;
  yours = middle - half;
  theirs = middle + half;
  const shift =
    Math.max(0, PLOT_TOP - 22 - Math.min(yours, theirs)) - Math.max(0, Math.max(yours, theirs) - (PLOT_BOTTOM - 26));
  return { you: yours + shift, ghost: theirs + shift };
}

/** Whether a number beside the plot is clear of both tags. */
export function clearOfTags(y: number, tags: { you: number; ghost: number } | null): boolean {
  return !tags || [tags.you, tags.ghost].every((top) => Math.abs(y - top - TAG_HALF) > 27);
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
