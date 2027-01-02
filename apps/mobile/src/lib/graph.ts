/**
 * The maths of every graph that looks like Today's: where things stand on the paper, which numbers
 * and dates fit, the line through recent entries and the day it reaches a target. Free of React
 * Native, so it runs under `node --test`. Coordinates are dp from the top left of the card or ribbon.
 */
import { linePath } from './chartGeometry.ts';

/** The band the curves are drawn in, on something `width` wide. */
export interface GraphBox {
  width: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Left edge of the numbers beside the plot. */
  numbers: number;
}

/** The plot of a graph's card, `width` wide, with its headline above and its ranges below. */
export const cardBox = (width: number, { top = 140, bottom = 352 }: { top?: number; bottom?: number } = {}): GraphBox => ({
  width, left: 14, right: width - 54, top, bottom, numbers: width - 44,
});

// ---- Levels ----

export interface Scale {
  /** The values at the bottom and the top of the plot. */
  low: number;
  high: number;
  levels: number[];
}

const levelStep = (span: number, steps: readonly number[], most: number) => steps.find((size) => span / size <= most) ?? steps[steps.length - 1];

function levelsFrom(low: number, high: number, step: number): number[] {
  // Counted in whole steps, so 0.1 added again and again never misses the last line.
  const count = Math.floor((high - low) / step + 1e-6);
  return Array.from({ length: count + 1 }, (_, index) => Number((low + index * step).toPrecision(12)));
}

/** For a climb: the target, or a curve that is above it, is the top edge. `most` steps at most. */
export function climbScale(values: readonly number[], target: number, steps: readonly number[], most: number): Scale {
  const lowest = Math.min(...values);
  const high = Math.max(target, ...values);
  const step = levelStep(high - lowest, steps, most);
  const low = Math.floor(lowest / step + 1e-6) * step;
  return high > low ? { low, high, levels: levelsFrom(low, high, step) } : { low, high: low + step, levels: [low, low + step] };
}

/** For a curve that may go either way: round edges around `values`, which should hold the target too. */
export function roundScale(values: readonly number[], steps: readonly number[], most = 5): Scale {
  const [lowest, highest] = [Math.min(...values), Math.max(...values)];
  const step = levelStep(highest - lowest, steps, most);
  let low = Math.floor(lowest / step + 1e-6) * step;
  let high = Math.ceil(highest / step - 1e-6) * step;
  if (high <= low) [low, high] = [low - step, low + step];
  return { low, high, levels: levelsFrom(low, high, step) };
}

/** The next round value above, and not one that is all but reached: at least 0.6 of `every` away. */
export const nextRound = (value: number, every: number) => (Math.floor(value / every + 0.4 + 1e-9) + 1) * every;

// ---- Trend and forecast ----

export interface GraphEntry {
  /** `YYYY-MM-DD` */
  dateKey: string;
  value: number;
}

const DAY = 86_400_000;
const dayNumber = (dateKey: string) => Math.round(Date.parse(`${dateKey}T00:00:00Z`) / DAY);
/** Whole days from one date to another. */
export const daysApart = (from: string, to: string) => dayNumber(to) - dayNumber(from);
const dateAfter = (dateKey: string, days: number) => new Date((dayNumber(dateKey) + days) * DAY).toISOString().slice(0, 10);

/** What the straight line through the points gains a day; null when they all stand on one day. */
export function slopePerDay(points: ReadonlyArray<{ day: number; value: number }>): number | null {
  const count = points.length;
  const middle = points.reduce((sum, point) => sum + point.day, 0) / count;
  const average = points.reduce((sum, point) => sum + point.value, 0) / count;
  const spread = points.reduce((sum, point) => sum + (point.day - middle) ** 2, 0);
  return spread > 0 ? points.reduce((sum, point) => sum + (point.day - middle) * (point.value - average), 0) / spread : null;
}

export interface Forecast {
  /** From the last entry to the target. */
  days: number;
  dateKey: string;
}

/**
 * When the line through the last five weeks reaches `target`. Null with fewer than four entries
 * there, when it does not head to the target, or when that is over `within` days from today: then
 * say what is left, and no date. `entries` are oldest first.
 */
export function forecastOf(
  entries: readonly GraphEntry[],
  target: number,
  today: string,
  { within, window = 35, least = 4 }: { within: number; window?: number; least?: number },
): Forecast | null {
  const last = entries[entries.length - 1];
  const recent = entries.filter(({ dateKey }) => daysApart(dateKey, today) >= 0 && daysApart(dateKey, today) <= window);
  if (!last || recent.length < least) return null;
  const slope = slopePerDay(recent.map(({ dateKey, value }) => ({ day: dayNumber(dateKey), value })));
  const missing = target - last.value;
  if (!slope || !missing || Math.sign(slope) !== Math.sign(missing)) return null;
  const days = Math.max(1, Math.round(missing / slope));
  const dateKey = dateAfter(last.dateKey, days);
  const ahead = daysApart(today, dateKey);
  return ahead > 0 && ahead <= within ? { days, dateKey } : null;
}

/** The ghost for each of your days: what the period before last held at that day, null before its first entry. Both count days from their period's start. */
export function ghostOn(days: readonly number[], before: ReadonlyArray<{ day: number; value: number }>): Array<number | null> {
  return days.map((day) => before.filter((entry) => entry.day <= day).at(-1)?.value ?? null);
}

// ---- The line graph ----

export interface LineGraphInput {
  box: GraphBox;
  /** The line, oldest first. Never empty. */
  values: readonly number[];
  /** Days since the first entry, for entries that are not one a day. */
  days?: readonly number[];
  scale: Scale;
  /** The dashed line, and a second, dotted one. Both belong inside the scale. */
  target?: number | null;
  second?: number | null;
  /** The period before, aligned by position; null where it has nothing. */
  ghost?: ReadonlyArray<number | null> | null;
  /** Single days as loose dots, for a line that is their average; null where there is none. */
  singles?: ReadonlyArray<number | null> | null;
  /** Days from the last entry to the target, drawn as dashes with a ring at their end. */
  forecastDays?: number | null;
  /** Entries with a line to their date, latest first; else four, evenly apart. */
  stops?: readonly number[];
  /** Dates closer than this lose theirs, the older one first. */
  stopGap?: number;
  /** A dot on every so many entries; 0 for none. Dropped over 31 entries unless given. */
  dots?: { every: number; size: number };
  stickWidth?: number;
  /** Free room after the last entry, as a part of the time shown. */
  rest?: number;
  /** Numbers only every second level once there are six. */
  sparse?: boolean;
}

export interface LineGraph {
  box: GraphBox;
  count: number;
  target: number | null;
  second: number | null;
  x: (index: number) => number;
  y: (value: number) => number;
  /** The entry nearest to a place on the plot. */
  nearest: (x: number) => number;
  /** Lines of the paper, and which carry a number. */
  levels: Array<{ value: number; y: number; labelled: boolean }>;
  /** Lines down to the dates, and which carry one. */
  stops: Array<{ index: number; x: number; labelled: boolean }>;
  /** The side of the target line that the curve leaves free. */
  targetSide: 'left' | 'right';
  /** The ring at the forecast's end, and whether its date fits. */
  end: { x: number; y: number; labelled: boolean } | null;
  paths: {
    paper: string;
    target: string;
    second: string;
    line: string;
    area: string;
    ghost: string;
    /** A stick per entry between the curves, where you are ahead and where you are behind. */
    ahead: string;
    behind: string;
    dots: string;
    singles: string;
    forecast: string;
  };
  stickWidth: number;
}

/** A level this close to a target leaves the number to it. */
const NUMBER_ROOM = 15;
/** The leftmost place whose date still fits. */
const DATE_ROOM = 30;
/** How far the lines of the paper pass the plot. */
const OVER = 8;

const round = (value: number) => Math.round(value * 10) / 10;

function dotPath(x: number, y: number, r: number): string {
  return `M${round(x - r)} ${round(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

export function buildLineGraph({
  box, values, days, scale: { low, high, levels: levelValues }, target = null, second = null, ghost = null, singles = null,
  forecastDays = null, stops: given, stopGap = 50, dots, stickWidth, rest = 0.04, sparse = false,
}: LineGraphInput): LineGraph {
  const { left, right, top, bottom } = box;
  const count = values.length;
  const last = count - 1;
  const day = (index: number) => (days ? days[index] - days[0] : index);
  const held = day(last);
  const ahead = target === null ? null : forecastDays;
  const whole = held + (ahead ?? held * rest);

  // A single entry stands at the right, where the newest always is.
  const x = (index: number) => (whole > 0 ? left + (day(index) * (right - left)) / whole : right);
  const y = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
  const nearest = (place: number) => {
    let best = 0;
    for (let index = 1; index < count; index++) if (Math.abs(x(index) - place) < Math.abs(x(best) - place)) best = index;
    return best;
  };

  const marks = [target, second].filter((value): value is number => value !== null);
  const levels = levelValues.map((value, index) => ({
    value,
    y: y(value),
    // A target has its own number.
    labelled: (!sparse || levelValues.length < 6 || (levelValues.length - 1 - index) % 2 === 0) && marks.every((mark) => Math.abs(y(value) - y(mark)) >= NUMBER_ROOM),
  }));

  const end = ahead !== null && target !== null ? { x: right, y: y(target), labelled: right - x(last) > stopGap } : null;
  const taken: number[] = end?.labelled ? [right] : [];
  const places = given ?? [...new Set([last, ...[2, 1, 0].map((third) => Math.round((third * last) / 3))])];
  const stops = places.map((index) => {
    const at = x(index);
    const labelled = at > DATE_ROOM && taken.every((other) => Math.abs(other - at) > stopGap);
    if (labelled) taken.push(at);
    return { index, x: at, labelled };
  });

  const line = linePath(values, (index) => round(x(index)), (value) => round(y(value)));
  const sticks = (leading: boolean) =>
    values
      .map((value, index) => {
        const other = ghost?.[index] ?? null;
        if (other === null || value >= other !== leading || Math.abs(y(value) - y(other)) <= 1) return '';
        return `M${round(x(index))} ${round(y(value))}V${round(y(other))}`;
      })
      .join('');
  const { every, size } = dots ?? { every: count <= 31 && !singles ? 1 : 0, size: 3.5 };
  const across = (value: number | null) => (value === null ? '' : `M0 ${round(y(value))}H${right + OVER}`);
  // The curve climbs or falls across the plot, so the target's words go where it is further away.
  const early = values[Math.floor(count / 5)];
  const middle = (low + high) / 2;

  return {
    box, count, target, second, x, y, nearest, levels, stops, end,
    targetSide: (target ?? high) >= middle === early < middle ? 'left' : 'right',
    paths: {
      paper:
        levels.map((level) => across(level.value)).join('') +
        [...stops, ...(end ? [end] : [])].map((stop) => `M${round(stop.x)} ${top - OVER}V${bottom}`).join(''),
      target: across(target),
      second: across(second),
      line,
      area: count > 1 ? `${line}V${bottom}H${round(x(0))}Z` : '',
      ghost: ghost ? linePath(ghost, (index) => round(x(index)), (value) => round(y(value))) : '',
      ahead: ghost ? sticks(true) : '',
      behind: ghost ? sticks(false) : '',
      dots: every ? values.map((value, index) => ((last - index) % every === 0 ? dotPath(x(index), y(value), size) : '')).join('') : '',
      singles: (singles ?? []).map((value, index) => (value === null ? '' : dotPath(x(index), y(value), count > 40 ? 1.6 : 3))).join(''),
      forecast: end ? `M${round(x(last))} ${round(y(values[last]))}L${round(end.x)} ${round(end.y)}` : '',
    },
    stickWidth: stickWidth ?? round(Math.max(1, Math.min(5, ((right - left) / count) * 0.36))),
  };
}

/** Half the height of a two-line tag such as "You 658". */
const TAG_HALF = 19;
const TAG_GAP = 42;

/** Tops of the "You" and "Ghost" tags at the curves' ends, pushed apart when they would touch. */
export function restingTags({ y, box }: Pick<LineGraph, 'y' | 'box'>, you: number, ghost: number): { you: number; ghost: number } {
  let yours = y(you) - TAG_HALF;
  let theirs = y(ghost) - TAG_HALF;
  if (Math.abs(yours - theirs) >= TAG_GAP) return { you: yours, ghost: theirs };
  const middle = (yours + theirs) / 2;
  const half = you >= ghost ? TAG_GAP / 2 : -TAG_GAP / 2;
  yours = middle - half;
  theirs = middle + half;
  const shift =
    Math.max(0, box.top - 22 - Math.min(yours, theirs)) - Math.max(0, Math.max(yours, theirs) - (box.bottom - 26));
  return { you: yours + shift, ghost: theirs + shift };
}

/** Whether a number beside the plot is clear of both tags. */
export function clearOfTags(y: number, tags: { you: number; ghost: number } | null): boolean {
  return !tags || [tags.you, tags.ghost].every((top) => Math.abs(y - top - TAG_HALF) > 27);
}

// ---- The bar graph ----

export interface BarGraphInput {
  box: GraphBox;
  /** One bar each, oldest first. Never empty. */
  values: readonly number[];
  /** The dashed line, such as last week's total. */
  target?: number | null;
  /** What the last bar should reach, drawn as a dashed bar around it. */
  forecast?: number | null;
  /** Sizes a level may have, smallest first. */
  steps: readonly number[];
  /** Bars with a date, latest first; else four, evenly apart. */
  stops?: readonly number[];
  /** The value at the top edge, where it is always the same, such as 100%. */
  high?: number;
  /** Without these lines down to the dates, for bars that all have one. */
  posts?: boolean;
  /** The free room beside a bar, and how round its top is. */
  bar?: { gap: number; round: number };
}

export interface BarGraph {
  box: GraphBox;
  count: number;
  target: number | null;
  /** The width of a bar with the gaps beside it; the first begins at `box.left`. */
  slot: number;
  y: (value: number) => number;
  levels: Array<{ value: number; y: number }>;
  stops: Array<{ index: number; x: number }>;
  bars: string[];
  paths: { paper: string; target: string; forecast: string };
}

const BAR = { gap: 3, round: 6 };
/** Free room above the tallest bar. */
const HEADROOM = 1.02;

/** A bar with a round top, open at its foot. Nothing for no height. */
function barPath(left: number, right: number, top: number, bottom: number, most: number): string {
  const r = Math.min(most, (right - left) / 2, bottom - top);
  if (r <= 0) return '';
  return `M${round(left)} ${bottom}V${round(top + r)}q0 ${round(-r)} ${round(r)} ${round(-r)}H${round(right - r)}q${round(r)} 0 ${round(r)} ${round(r)}V${bottom}`;
}

export function buildBarGraph({ box, values, target = null, forecast = null, steps, stops: given, high: edge, posts = true, bar: shape = BAR }: BarGraphInput): BarGraph {
  const { left, right, top, bottom } = box;
  const count = values.length;
  const last = count - 1;
  const highest = edge ?? Math.max(0, target ?? 0, forecast ?? 0, ...values) * HEADROOM;
  const step = levelStep(highest, steps, 4);
  const high = highest || step;
  const slot = (right - left) / count;
  const middle = (index: number) => left + slot * (index + 0.5);
  const y = (value: number) => bottom - (value / high) * (bottom - top);
  const levels = levelsFrom(0, high, step).map((value) => ({ value, y: y(value) }));
  const places = given ?? [...new Set([last, ...[2, 1, 0].map((third) => Math.round((third * last) / 3))])];
  const stops = places.map((index) => ({ index, x: middle(index) }));
  const bar = (index: number, value: number) =>
    barPath(left + slot * index + shape.gap, left + slot * (index + 1) - shape.gap, y(value), bottom, shape.round);
  return {
    box, count, target, slot, y, levels, stops,
    bars: values.map((value, index) => bar(index, value)),
    paths: {
      paper:
        levels.map((level) => `M0 ${round(level.y)}H${right + OVER}`).join('') +
        (posts ? stops.map((stop) => `M${round(stop.x)} ${top - OVER}V${bottom}`).join('') : ''),
      target: target === null ? '' : `M0 ${round(y(target))}H${right + OVER}`,
      forecast: forecast !== null && forecast > values[last] ? bar(last, forecast) : '',
    },
  };
}
