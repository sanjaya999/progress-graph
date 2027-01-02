/**
 * "Your ground": every walk's short route drawn over the others, and how much of it was new. It is
 * worked out on the phone from the routes the list already keeps, and goes nowhere. Free of React
 * Native, so it runs under `node --test`. Places are metres east and south of a middle.
 */
import { addDays, getIsoWeekKey, getPeriodStartDateKey } from '../../../../../packages/core/src/periods.ts';
import { decodeRoute } from './codec.ts';
import { realWalks } from './ride.ts';
import type { CleanPoint, WalkRecord } from './types.ts';
import { dated, paceClock } from './view.ts';

export type Spot = readonly [x: number, y: number];
/** A walk in one piece for each time it was paused by hand, as [longitude, latitude]. */
export type GeoLines = ReadonlyArray<ReadonlyArray<readonly [lng: number, lat: number]>>;

const METRES_PER_DEGREE = 111_195;
/** Walks with more unwalked land than this between them are drawn apart. */
const APART_M = 1_500;
/** Ground counts as walked within about this much of an earlier walk, which is as well as a phone knows its place. */
const CELL_M = 35;
/** How often a route is looked at. */
const STEP_M = 20;
/** A walk that comes back over its own steps after this many looks walks nothing new. */
const BACK = 6;
/** Cells on both sides of zero, so that a pair of them makes one number. */
const HALF = 1 << 20;

interface Box { left: number; right: number; top: number; bottom: number }

/** One walk in metres. */
export interface GroundWalk {
  id: string;
  dateKey: string;
  lines: Spot[][];
  /** Metres where no earlier walk had been. */
  freshM: number;
}

export interface GroundPlace {
  /** Oldest first. */
  walks: GroundWalk[];
  box: Box;
}

const decoded = new WeakMap<WalkRecord, GeoLines>();

const toLines = (points: readonly CleanPoint[]): GeoLines => {
  const lines: Array<Array<[number, number]>> = [];
  points.forEach(({ lat, lng, segment }, index) => {
    if (index === 0 || points[index - 1].segment !== segment) lines.push([]);
    lines[lines.length - 1].push([lng, lat]);
  });
  return lines.filter((line) => line.length > 1);
};

/** The short route of a walk; nothing for one without. */
export function previewLines(walk: WalkRecord): GeoLines {
  const known = decoded.get(walk);
  if (known) return known;
  let lines: GeoLines = [];
  const encoded = walk.previewRoute ?? walk.routeEncoded;
  if (encoded) {
    try {
      lines = toLines(decodeRoute(encoded));
    } catch {
      // Without a readable route it is left out.
    }
  }
  decoded.set(walk, lines);
  return lines;
}

const boxOf = (spots: Iterable<readonly [number, number]>): Box => {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const [x, y] of spots) {
    if (x < box.left) box.left = x;
    if (x > box.right) box.right = x;
    if (y < box.top) box.top = y;
    if (y > box.bottom) box.bottom = y;
  }
  return box;
};
const around = (boxes: readonly Box[]): Box => boxOf(boxes.flatMap(({ left, right, top, bottom }) => [[left, top], [right, bottom]] as Spot[]));

/** From degrees to metres around a middle. */
function projection({ left, right, top, bottom }: Box) {
  const [lng0, lat0] = [(left + right) / 2, (top + bottom) / 2];
  const wide = Math.max(0.01, Math.cos((lat0 * Math.PI) / 180)) * METRES_PER_DEGREE;
  return ([lng, lat]: readonly [number, number]): Spot => [(lng - lng0) * wide, (lat0 - lat) * METRES_PER_DEGREE];
}

/** How far two boxes in degrees are from each other, in metres; 0 when they touch. */
function gapM(a: Box, b: Box): number {
  const between = (from: number, to: number, start: number, end: number) => Math.max(0, start - to, from - end);
  const wide = Math.cos((((a.top + a.bottom) / 2) * Math.PI) / 180);
  return Math.hypot(between(a.left, a.right, b.left, b.right) * wide, between(a.top, a.bottom, b.top, b.bottom)) * METRES_PER_DEGREE;
}

/** Walks that belong together, as lists of their places in `boxes`. */
function groups(boxes: readonly Box[]): number[][] {
  const head = boxes.map((_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (head[at] !== at) at = head[at] = head[head[at]];
    return at;
  };
  for (let one = 1; one < boxes.length; one++) for (let other = 0; other < one; other++) {
    const [a, b] = [find(one), find(other)];
    if (a !== b && gapM(boxes[one], boxes[other]) <= APART_M) head[a] = b;
  }
  const byHead = new Map<number, number[]>();
  boxes.forEach((_, index) => byHead.set(find(index), [...(byHead.get(find(index)) ?? []), index]));
  return [...byHead.values()];
}

const cellOf = (x: number, y: number) => (Math.round(x / CELL_M) + HALF) * 2 * HALF + Math.round(y / CELL_M) + HALF;

/** Walks along `lines` and gathers what is new against `walked`, which then knows this walk too. */
function walkOver(lines: readonly Spot[][], walked: Set<number>): { freshM: number; pieces: Spot[][] } {
  const own = new Map<number, number>();
  const pieces: Spot[][] = [];
  let fresh = 0;
  let look = 0;
  for (const line of lines) {
    let piece: Spot[] = [];
    const end = () => {
      if (piece.length > 1) pieces.push(piece);
      piece = [];
    };
    let left = 0;
    for (let index = 1; index < line.length; index++) {
      const [[x0, y0], [x1, y1]] = [line[index - 1], line[index]];
      const length = Math.hypot(x1 - x0, y1 - y0);
      for (; left < length; left += STEP_M) {
        const [x, y] = [x0 + ((x1 - x0) * left) / length, y0 + ((y1 - y0) * left) / length];
        const cell = cellOf(x, y);
        const before = own.get(cell);
        if (walked.has(cell) || (before !== undefined && look - before > BACK)) end();
        else {
          fresh++;
          piece.push([x, y]);
        }
        // The cells around it count as walked too.
        if (!own.has(-cell)) {
          own.set(-cell, look);
          for (let across = -1; across <= 1; across++) for (let down = -1; down <= 1; down++) {
            const near = cell + across * 2 * HALF + down;
            if (!own.has(near)) own.set(near, look);
          }
        }
        look++;
      }
      left -= length;
    }
    end();
  }
  for (const cell of own.keys()) if (cell > 0) walked.add(cell);
  return { freshM: fresh * STEP_M, pieces };
}

/** All ground walked, the place with the most walks first. Rides and walks without a route are left out. */
export function buildGround(walks: readonly WalkRecord[]): GroundPlace[] {
  const mapped = realWalks(walks).filter((walk) => previewLines(walk).length > 0).sort((a, b) => a.startedAt - b.startedAt);
  const boxes = mapped.map((walk) => boxOf(previewLines(walk).flat()));
  return groups(boxes)
    .map((members) => {
      const place = projection(around(members.map((index) => boxes[index])));
      const walked = new Set<number>();
      const drawn = members.map((index): GroundWalk => {
        const lines = previewLines(mapped[index]).map((line) => line.map(place));
        return { id: mapped[index].id, dateKey: mapped[index].dateKey, lines, freshM: walkOver(lines, walked).freshM };
      });
      return { walks: drawn, box: around(drawn.map(({ lines }) => boxOf(lines.flat()))) };
    })
    .sort((a, b) => b.walks.length - a.walks.length);
}

/** What one walk added to the ground of those before it, in metres and as lines for the map. */
export function newGround(walk: WalkRecord, route: readonly CleanPoint[], walks: readonly WalkRecord[]): { freshM: number; lines: GeoLines } {
  const own = toLines(route);
  if (own.length === 0) return { freshM: 0, lines: [] };
  const box = boxOf(own.flat());
  const place = projection(box);
  const walked = new Set<number>();
  for (const other of realWalks(walks)) {
    if (other.id === walk.id || other.startedAt >= walk.startedAt) continue;
    const lines = previewLines(other);
    if (lines.length && gapM(box, boxOf(lines.flat())) < 2 * CELL_M) walkOver(lines.map((line) => line.map(place)), walked);
  }
  const { freshM, pieces } = walkOver(own.map((line) => line.map(place)), walked);
  const [lng0, lat0] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const wide = Math.max(0.01, Math.cos((lat0 * Math.PI) / 180)) * METRES_PER_DEGREE;
  return { freshM, lines: pieces.map((piece) => piece.map(([x, y]) => [lng0 + x / wide, lat0 - y / METRES_PER_DEGREE] as const)) };
}

// ---- What the card says ----

export type GroundRange = 'week' | 'month' | 'all';

/** The first day of a range; an empty string is before every day. */
export function rangeStart(range: GroundRange, today: string): string {
  if (range === 'week') return getPeriodStartDateKey(getIsoWeekKey(today), 'weekly');
  return range === 'month' ? addDays(today, -29) : '';
}

const km1 = (metres: number) => (metres / 1000).toFixed(1);
const freshIn = (walks: readonly GroundWalk[], from: string) => walks.reduce((sum, walk) => sum + (walk.dateKey >= from ? walk.freshM : 0), 0);

/** The big number and the words beside it, for a range or for the walk that is chosen. */
export function groundWords({ walks }: GroundPlace, range: GroundRange, today: string, chosen: GroundWalk | null): { figure: string; unit: string; beside: string } {
  if (chosen) return { figure: km1(chosen.freshM), unit: 'km of new streets', beside: 'on this walk' };
  const figure = km1(freshIn(walks, rangeStart(range, today)));
  if (range !== 'all') return { figure, unit: 'km of new streets', beside: range === 'week' ? 'this week' : 'in 30 days' };
  const week = freshIn(walks, rangeStart('week', today));
  return { figure, unit: 'km of streets walked', beside: week >= 50 ? `${km1(week)} km new this week` : 'nothing new this week' };
}

/** Three facts about the walks of a range, with or without a route: how many, the longest and the fastest kilometre. */
export function groundFacts(walks: readonly WalkRecord[], range: GroundRange, today: string): Array<{ name: string; value: string; unit?: string; sub: string }> {
  const from = rangeStart(range, today);
  const inside = realWalks(walks).filter((walk) => walk.dateKey >= from);
  const first = inside.reduce<WalkRecord | null>((old, walk) => (!old || walk.startedAt < old.startedAt ? walk : old), null);
  const longest = inside.reduce<WalkRecord | null>((top, walk) => (walk.distanceM > (top?.distanceM ?? 0) ? walk : top), null);
  const paceOf = ({ distanceM, fastestKmSec, avgPaceSecPerKm }: WalkRecord) => (distanceM < 1000 ? Infinity : (fastestKmSec || avgPaceSecPerKm) ?? Infinity);
  const fastest = inside.reduce<WalkRecord | null>((top, walk) => (paceOf(walk) < (top ? paceOf(top) : Infinity) ? walk : top), null);
  return [
    { name: 'Walks', value: String(inside.length), sub: range === 'week' ? 'this week' : range === 'month' ? 'in 30 days' : first ? `since ${dated(first.dateKey)}` : 'so far' },
    { name: 'Longest', value: longest ? km1(longest.distanceM) : '–', ...(longest ? { unit: 'km' } : {}), sub: longest ? dated(longest.dateKey) : 'none yet' },
    { name: 'Fastest km', value: fastest ? paceClock(paceOf(fastest)) : '–', sub: fastest ? dated(fastest.dateKey) : 'none yet' },
  ];
}

// ---- The drawing ----

export interface GroundFit { scale: number; x: number; y: number }

/** Places a box of metres on a card, `width` wide, under its headline. */
export function fitGround({ left, right, top, bottom }: Box, width: number, { height = 250, middle = 225, most = 0.4 } = {}): GroundFit {
  const scale = Math.min((width - 36) / Math.max(1, right - left), height / Math.max(1, bottom - top), most);
  return { scale, x: width / 2 - ((left + right) / 2) * scale, y: middle - ((top + bottom) / 2) * scale };
}

const one = (value: number) => Math.round(value * 10) / 10;

export const groundPath = (walks: ReadonlyArray<Pick<GroundWalk, 'lines'>>, { scale, x, y }: GroundFit): string =>
  walks.flatMap(({ lines }) => lines.map((line) => line.map(([east, south], index) => `${index ? 'L' : 'M'}${one(x + east * scale)} ${one(y + south * scale)}`).join(''))).join('');

/** The most drawings laid over each other. */
const LAYERS = 24;

/**
 * The walks as a few see-through drawings, so that a street walked often shines through them. Walks
 * that follow each other, which are the ones likely to take the same street, go to different ones.
 */
export function groundLayers(walks: readonly GroundWalk[], fit: GroundFit, most = LAYERS): string[] {
  const count = Math.min(most, walks.length);
  return Array.from({ length: count }, (_, layer) => groundPath(walks.filter((_walk, index) => index % count === layer), fit));
}

/** The way a dot takes along a walk: parts of its length from 0 to 1, with its place at each. */
export function tripOf({ lines }: GroundWalk, { scale, x, y }: GroundFit): { at: number[]; x: number[]; y: number[] } {
  const spots = lines.flat();
  const far = [0];
  for (let index = 1; index < spots.length; index++) far.push(far[index - 1] + Math.hypot(spots[index][0] - spots[index - 1][0], spots[index][1] - spots[index - 1][1]));
  const whole = far[far.length - 1] || 1;
  return { at: far.map((value) => value / whole), x: spots.map(([east]) => one(x + east * scale)), y: spots.map(([, south]) => one(y + south * scale)) };
}

function distanceTo([px, py]: Spot, [ax, ay]: Spot, [bx, by]: Spot): number {
  const [dx, dy] = [bx - ax, by - ay];
  const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * along, py - ay - dy * along);
}

/** The walk under a tap at `place` on the card. Another tap at the same place takes the next one there. */
export function pickWalk(walks: readonly GroundWalk[], fit: GroundFit, place: Spot, chosen: string | null, reach = 26): string | null {
  const spot: Spot = [(place[0] - fit.x) / fit.scale, (place[1] - fit.y) / fit.scale];
  const hits = [...walks].reverse().filter(({ lines }) => lines.some((line) => line.some((at, index) => index > 0 && distanceTo(spot, line[index - 1], at) <= reach / fit.scale)));
  if (hits.length === 0) return null;
  return hits[(hits.findIndex(({ id }) => id === chosen) + 1) % hits.length].id;
}
