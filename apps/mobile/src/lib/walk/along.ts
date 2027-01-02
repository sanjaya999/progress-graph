/**
 * A finished walk from its start to its end: pace (or the speed of a ride) and height at even steps
 * along the way, where the finger is, and the usual pace to hold it against. Free of React Native,
 * so it runs under `node --test`.
 */
import { buildLineGraph, cardBox, roundScale } from '../graph.ts';
import type { LineGraph } from '../graph.ts';
import { formatNumber } from '../numbers.ts';
import { haversineM, movingMsBetween, smoothElevation } from './math.ts';
import { realWalks } from './ride.ts';
import type { CleanPoint, WalkRecord } from './types.ts';
import { paceClock } from './view.ts';

/** How many places along the way have a value. */
const PIECES = 80;
/** A value is that of this much of the way around it, so that GPS noise does not show as a race. */
const AROUND_M = 60;
/** No walking is outside this, in seconds a km. */
const SLOWEST = 1800;
const FASTEST = 180;
/** Shorter walks have no line worth drawing. */
const LEAST_M = 200;

export interface Way {
  distanceM: number;
  /** Metres and walking time from the start to each point; a pause adds nothing. */
  far: number[];
  spent: number[];
  points: readonly CleanPoint[];
}

export function wayOf(points: readonly CleanPoint[]): Way {
  const far = [0];
  const spent = [0];
  for (let index = 1; index < points.length; index++) {
    const [from, to] = [points[index - 1], points[index]];
    const step = from.segment === to.segment ? haversineM(from.lat, from.lng, to.lat, to.lng) : 0;
    far.push(far[index - 1] + step);
    spent.push(spent[index - 1] + (from.segment === to.segment ? movingMsBetween(step, to.timeMs - from.timeMs) : 0));
  }
  return { distanceM: far[far.length - 1] ?? 0, far, spent, points };
}

/** The last point at or before `metres`, and how far on the way to the next one. */
function spotAt(far: readonly number[], metres: number): { index: number; share: number } {
  let low = 0;
  let high = far.length - 1;
  if (metres <= 0 || high < 1) return { index: 0, share: 0 };
  if (metres >= far[high]) return { index: high - 1, share: 1 };
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (far[middle] <= metres) low = middle;
    else high = middle;
  }
  return { index: low, share: (metres - far[low]) / (far[high] - far[low] || 1) };
}
const between = (values: readonly number[], { index, share }: { index: number; share: number }) => values[index] + ((values[index + 1] ?? values[index]) - values[index]) * share;

/** Where somebody was after `metres`, and how long they had walked. */
export function placeAt(way: Way, metres: number): { lat: number; lng: number; movingMs: number } {
  const at = spotAt(way.far, metres);
  return { lat: between(way.points.map(({ lat }) => lat), at), lng: between(way.points.map(({ lng }) => lng), at), movingMs: between(way.spent, at) };
}

export type Along = 'pace' | 'speed' | 'height';

/** A value for each of the places along the way, in seconds a km, km/h or metres; empty when there is nothing to draw. */
export function seriesOf(way: Way, kind: Along): number[] {
  if (way.points.length < 4 || way.distanceM < LEAST_M) return [];
  const around = Math.min(AROUND_M, way.distanceM / 8);
  const places = Array.from({ length: PIECES + 1 }, (_, index) => (index / PIECES) * way.distanceM);
  if (kind === 'height') {
    const heights = smoothElevation(way.points);
    const known = heights.find((value) => value !== null);
    if (known === undefined || known === null) return [];
    let last = known;
    const whole = heights.map((value) => (last = value ?? last));
    return places.map((place) => {
      const looks = [-around, -around / 2, 0, around / 2, around].map((by) => between(whole, spotAt(way.far, Math.max(0, Math.min(way.distanceM, place + by)))));
      return looks.reduce((sum, value) => sum + value, 0) / looks.length;
    });
  }
  return places.map((place) => {
    const [from, to] = [Math.max(0, place - around), Math.min(way.distanceM, place + around)];
    const seconds = (between(way.spent, spotAt(way.far, to)) - between(way.spent, spotAt(way.far, from))) / 1000;
    const pace = (seconds / (to - from)) * 1000;
    return kind === 'speed' ? 3600 / Math.max(10, pace) : Math.max(FASTEST, Math.min(SLOWEST, pace));
  });
}

/** Seconds a km over every other real walk; null when there is none to hold it against. */
export function usualPace(walks: readonly WalkRecord[], except: string): number | null {
  const others = realWalks(walks).filter((walk) => walk.id !== except && walk.distanceM >= 500 && walk.movingMs > 0);
  const metres = others.reduce((sum, walk) => sum + walk.distanceM, 0);
  const pace = metres > 0 ? (others.reduce((sum, walk) => sum + walk.movingMs, 0) / metres) : 0;
  return pace >= FASTEST && pace <= SLOWEST ? pace : null;
}

// ---- The graph ----

/** A card of this height, without ranges under it. */
export const ALONG_HEIGHT = 316;

/** The room "Your usual" takes. */
const WORDS = { width: 72, height: 22 };

/** Pace is drawn upside down, the quicker the higher. */
export const isFlipped = (kind: Along) => kind === 'pace';

export function alongGraph(series: readonly number[], kind: Along, { width, distanceM, usual }: { width: number; distanceM: number; usual: number | null }): { graph: LineGraph; values: number[] } | null {
  if (series.length < 2) return null;
  const sign = isFlipped(kind) ? -1 : 1;
  const values = series.map((value) => sign * value);
  const target = kind === 'pace' && usual !== null ? -usual : null;
  const steps = kind === 'pace' ? [15, 30, 60, 120, 300, 600] : kind === 'speed' ? [1, 2, 5, 10, 20, 50] : [5, 10, 20, 50, 100, 200, 500];
  const scale = roundScale(target === null ? values : [...values, target], steps, 4);
  const every = distanceM > 30_000 ? 10_000 : distanceM > 12_000 ? 5_000 : distanceM > 5_500 ? 2_000 : 1_000;
  const stops: number[] = [];
  for (let metres = every; metres < distanceM - 60; metres += every) stops.push(Math.round((metres / distanceM) * (series.length - 1)));
  const graph = buildLineGraph({ box: cardBox(width, { top: 124, bottom: 268 }), values, scale, target, stops: stops.reverse(), stopGap: 42, dots: { every: 0, size: 0 }, rest: 0 });
  if (target !== null) {
    // The words on the dashed line go to the side where the curve crosses them least.
    const words = graph.y(target) - WORDS.height;
    const inWay = (from: number, to: number) => values.filter((value, index) => graph.x(index) >= from && graph.x(index) <= to && graph.y(value) > words - 4 && graph.y(value) < words + WORDS.height + 2).length;
    graph.targetSide = inWay(graph.box.left, 20 + WORDS.width) <= inWay(graph.box.right - 8 - WORDS.width, graph.box.right) ? 'left' : 'right';
  }
  return { values, graph };
}

/** The kilometre under a line of the graph. */
export const kmAt = (index: number, count: number, distanceM: number) => `${Math.round(((index / (count - 1)) * distanceM) / 1000)} km`;

const unitOf = { pace: 'a km', speed: 'km/h', height: 'm high' } as const;
export const alongValue = (value: number, kind: Along) => (kind === 'pace' ? paceClock(Math.abs(value)) : kind === 'speed' ? value.toFixed(1) : formatNumber(value));

/** The big number and the words beside it: of the whole walk, or of the place under the finger. */
export function alongWords(kind: Along, series: readonly number[], way: Way, whole: { pace: number | null; climbM: number; usual: number | null }, picked: number | null): { figure: string; unit: string; beside: string } {
  if (picked !== null) {
    const metres = (picked / (series.length - 1)) * way.distanceM;
    return { figure: alongValue(series[picked], kind), unit: `${unitOf[kind]}, ${(metres / 1000).toFixed(2)} km in`, beside: `${clock(placeAt(way, metres).movingMs)} on the way` };
  }
  if (kind === 'height') return { figure: formatNumber(whole.climbM), unit: 'm climbed', beside: series.length ? `highest at ${formatNumber(Math.max(...series))} m` : 'no height on this walk' };
  if (kind === 'speed') return { figure: whole.pace ? (3600 / whole.pace).toFixed(1) : '–', unit: 'km/h, on average', beside: 'too fast for a walk' };
  const apart = whole.usual !== null && whole.pace !== null ? Math.round(whole.usual - whole.pace) : null;
  const beside = apart === null ? 'your first walk' : Math.abs(apart) < 2 ? 'your usual pace' : `${clock(Math.abs(apart) * 1000)} ${apart > 0 ? 'quicker' : 'slower'} than usual`;
  return { figure: paceClock(whole.pace), unit: 'a km, on average', beside };
}

/** "25:23", "1:02:03", "0:24". */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), String(seconds % 60).padStart(2, '0')];
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Where each full kilometre ended, every second one on a long walk, and none right at the end. */
export function kilometresOf(way: Way): Array<{ km: number; lat: number; lng: number }> {
  const whole = Math.floor((way.distanceM - 60) / 1000);
  const every = whole >= 24 ? 5 : whole >= 8 ? 2 : 1;
  return Array.from({ length: Math.max(0, Math.floor(whole / every)) }, (_, index) => {
    const km = (index + 1) * every;
    const { lat, lng } = placeAt(way, km * 1000);
    return { km, lat, lng };
  });
}

export interface SplitRow {
  name: string;
  /** How long its bar is, 0 to 1: the quickest is the longest. */
  length: number;
  isFastest: boolean;
  paceSecPerKm: number;
  climb: string;
}

/** One row for each kilometre. Only a full one can be the fastest, and only among others. */
export function splitRows(splits: ReadonlyArray<{ index: number; distanceM: number; paceSecPerKm: number; elevationDeltaM: number }>): SplitRow[] {
  const quick = (list: typeof splits) => Math.min(...list.map(({ paceSecPerKm }) => (paceSecPerKm > 0 ? paceSecPerKm : Infinity)));
  const full = splits.filter(({ distanceM }) => distanceM >= 990);
  const fastest = quick(full.length ? full : splits);
  const top = quick(splits);
  return splits.map((split) => {
    const isFull = split.distanceM >= 990;
    // Kilometres of one walk are much alike, so what is between them is drawn larger than it is.
    const share = split.paceSecPerKm > 0 && Number.isFinite(top) ? 1 - 2.6 * (1 - top / split.paceSecPerKm) : 0;
    const climb = Math.round(split.elevationDeltaM);
    return {
      name: isFull ? `Km ${split.index}` : `${(split.distanceM / 1000).toFixed(2)} km`,
      length: Math.max(0.15, Math.min(1, share)),
      isFastest: (isFull || full.length === 0) && (full.length ? full : splits).length > 1 && split.paceSecPerKm === fastest,
      paceSecPerKm: split.paceSecPerKm,
      climb: `${climb < 0 ? '−' : '+'}${Math.abs(climb)} m`,
    };
  });
}
