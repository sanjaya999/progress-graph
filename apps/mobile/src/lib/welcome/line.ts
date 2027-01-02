/**
 * The line that runs through the walkthrough: where every page lies on the phone, each page's piece of the
 * line, and the way from one to the next. Free of React Native, so it runs under `node --test`.
 *
 * Drawings are laid out on a board of 390 by 500, which `k` scales to the room between the words and the card
 * at the foot. The world is as wide as all pages side by side; page `i` begins at `i * page`.
 */
import type { PageId } from './record.ts';

export type Point = readonly [x: number, y: number];

export const BOARD = { width: 390, height: 500 } as const;

const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const between = (from: number, to: number, part: number) => from + (to - from) * part;
const round = (value: number) => Math.round(value * 10) / 10;

// ---- The phone ----

export interface Room {
  width: number;
  height: number;
  /** The status bar and the gesture bar. */
  top: number;
  bottom: number;
  /** The phone's text size. */
  scale: number;
}

/** In dp, apart from `page` and `pad`, which are in the board's units. */
export interface Frame extends Room {
  isSmall: boolean;
  /** The row with the small line and Skip. */
  bar: number;
  /** The headline: where it begins, and its two sizes of type. */
  head: number;
  title: number;
  titleLine: number;
  note: number;
  noteLine: number;
  /** From the bottom edge to the card, and the card. */
  foot: number;
  card: number;
  next: number;
  /** One unit of the board, and where the board begins. */
  k: number;
  art: number;
  page: number;
  /** What is free on either side of the board. */
  pad: number;
  /** Type on the board and in the card, as a multiple of its size in the design. */
  boardText: number;
  cardText: number;
  /** The last page: the ribbon's foot, and the paper on it. */
  ribbon: number;
  paper: number;
  paperHeight: number;
  paperBase: number;
}

/** The widest headline and note, in units of their own type size. */
const TITLE_EMS = 9.1;
const NOTE_EMS = 15.9;
const MARGINS = 44;

export function frameOf(room: Room): Frame {
  const { width, height, top, bottom, scale } = room;
  const isSmall = height < 720;
  const bar = top + (isSmall ? 0 : 4);
  const head = bar + 48 + (isSmall ? 0 : 8);
  const title = Math.min((isSmall ? 24 : 34) * Math.min(scale, 1.15), (width - MARGINS) / TITLE_EMS);
  const note = Math.min((isSmall ? 15 : 17) * scale, (width - MARGINS) / NOTE_EMS);
  const titleLine = title * 1.18;
  const noteLine = note * 1.36;
  const words = 2 * titleLine + 5 + noteLine;
  const foot = Math.max(bottom + 8, isSmall ? 12 : 16);
  const card = Math.round((isSmall ? 70 : 76) + (scale - 1) * 62);
  const from = head + words + (isSmall ? 6 : 16);
  const free = height - foot - card - 10 - from;
  const k = Math.min(width / BOARD.width, Math.max(free, 200) / BOARD.height);
  const page = width / k;
  const ribbon = head + words + (isSmall ? 88 : 126);
  const paper = head + words + 6;
  return {
    ...room, isSmall, bar, head, title, titleLine, note, noteLine, foot, card,
    next: isSmall || width < 340 ? 60 : 72,
    k, art: from + (free - BOARD.height * k) / 2,
    page, pad: (page - BOARD.width) / 2,
    // Words shrink less than the board does, as long as their boxes hold them.
    boardText: Math.min(Math.min(scale, 1.14) * (k < 0.9 ? Math.min(1, 1.25 * k) : k), 1.3 * k), cardText: Math.min(scale, 1.2),
    ribbon, paper, paperHeight: ribbon - paper, paperBase: ribbon - paper - 34,
  };
}

// ---- The pieces, on the board ----

const DAYS = [100, 105, 113, 110, 118, 126, 123, 131, 139, 137, 144, 152, 149] as const;
/** From one day to the next on the first page, and the height of a number there. */
export const DAY_STEP = 280 / 13;
export const heightOf = (index: number) => 440 - (index - 100) * 3.1;
/** Today with the goal open, and ticked. */
export const TODAY = { open: 157, done: 165, x: 308 } as const;

/** Rounds the corners of a route. */
function soft(points: readonly Point[], radius: number): Point[] {
  const out: Point[] = [points[0]];
  for (let index = 1; index < points.length - 1; index++) {
    const [[ax, ay], [bx, by], [cx, cy]] = [points[index - 1], points[index], points[index + 1]];
    const before = radius / Math.hypot(bx - ax, by - ay);
    const after = radius / Math.hypot(cx - bx, cy - by);
    const [sx, sy, ex, ey] = [between(bx, ax, before), between(by, ay, before), between(bx, cx, after), between(by, cy, after)];
    for (let step = 0; step <= 5; step++) {
      const t = step / 5;
      out.push([(1 - t) ** 2 * sx + 2 * t * (1 - t) * bx + t * t * ex, (1 - t) ** 2 * sy + 2 * t * (1 - t) * by + t * t * ey]);
    }
  }
  return [...out, points[points.length - 1]];
}

function wave(from: number, to: number, y: number, height: number, length: number): Point[] {
  const count = Math.floor((to - from) / 6);
  return Array.from({ length: count + 1 }, (_, index) => {
    const x = from + index * 6;
    return [x, y + height * Math.sin((x / length) * Math.PI * 2)];
  });
}

const GROWN: readonly Point[] = DAYS.map((value, index) => [28 + index * DAY_STEP, heightOf(value)]);
/** Yesterday: from here the line goes to today. */
export const YESTERDAY = GROWN[GROWN.length - 1];
export const ROUTE = soft([[14, 400.2], [92, 379.2], [110, 266.3], [188, 245.2], [206, 348.4], [276, 329.5], [308, 104.8], [342, 95.7]], 15);
const BEST: readonly Point[] = [[0, 214], [20, 205], [41, 212], [62, 190], [83, 196], [104, 175], [126, 182], [148, 158], [170, 149], [192, 156], [214, 128], [238, 117], [262, 94]];
const MINE: readonly Point[] = [[30, 268], [75, 246], [120, 222], [165, 198], [210, 160], [255, 134], [300, 96]];
export const THEIRS: readonly Point[] = [[30, 268], [75, 226], [120, 196], [165, 184], [210, 172], [255, 166], [308, 157]];
const WIDGET: readonly Point[] = [[0, 124], [30, 117], [62, 120], [96, 110], [130, 113], [164, 101], [198, 105], [232, 88], [266, 92], [300, 75], [342, 67]];
/** The water's rest, and the line between what leaves the phone and what stays. */
export const SURFACE = 296;
export const GROUND = 258;
export const BAR_Y = 246;

function pieceOf(page: PageId, { pad, k, art, paper, paperBase }: Frame): readonly Point[] {
  switch (page) {
    case 'goal': return [...GROWN, [TODAY.x, heightOf(TODAY.done)]];
    case 'gym': return [[20, BAR_Y], [372, BAR_Y]];
    case 'food': return wave(0, 384, SURFACE, 5, 96);
    case 'walk': return ROUTE;
    case 'days': return BEST;
    case 'friends': return MINE;
    case 'rest': return WIDGET.map(([x, y]) => [x - pad + (x * pad) / 195, y]);
    case 'truth': return wave(-pad, 372 + pad, GROUND, 5, 260);
    case 'start': return [[40 / k - pad, (paper + paperBase - art) / k]];
  }
}

// ---- The whole line ----

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What is drawn of the line on one page, in the world's units. */
export interface Tile {
  box: Box;
  line: string;
  /** The line after today on the first page, which waits for the finger: until then a tick moves today. */
  later: string;
  area: string;
  route: string;
  bar: string;
  dots: string;
}

export interface Story {
  pages: readonly PageId[];
  /** Every point of the line, left to right, in the world's units. */
  line: readonly Point[];
  /** Where the line's end is when page `i` is in front. */
  spots: readonly number[];
  tiles: readonly Tile[];
  /** Under the line: the water, and what never leaves the phone. Null without those pages. */
  water: { box: Box; path: string } | null;
  ground: { box: Box; path: string } | null;
}

/** From the left edge of page `at` to the board's own zero. */
export const originOf = (at: number, { page, pad }: Frame) => at * page + pad;

const SMOOTH = 18;

export function storyOf(pages: readonly PageId[], frame: Frame): Story {
  const pieces = pages.map((page, at) => pieceOf(page, frame).map(([x, y]): Point => [x + originOf(at, frame), y]));
  const line: Point[] = [];
  for (const piece of pieces) {
    const last = line[line.length - 1];
    if (last) {
      const [[ax, ay], [bx, by]] = [last, piece[0]];
      for (let step = 1; step < SMOOTH; step++) {
        const part = step / SMOOTH;
        line.push([between(ax, bx, part), between(ay, by, part * part * (3 - 2 * part))]);
      }
    }
    line.push(...piece);
  }
  const end = line[line.length - 1];
  // Without the last page it runs on, out of sight.
  if (pages[pages.length - 1] !== 'start') line.push([end[0] + 300, end[1]]);

  const spots = pages.map((page, at) => (page === 'food' ? 350 + originOf(at, frame) : pieces[at][pieces[at].length - 1][0]));
  const food = pages.indexOf('food');
  const truth = pages.indexOf('truth');
  return {
    pages, line, spots,
    tiles: pages.map((page, at) => tileOf(page, at, pieces[at], line, frame)),
    water: food < 0 ? null : under(line, originOf(food - 1, frame), originOf(food, frame) + frame.page + 60, spots[food], SURFACE),
    ground: truth < 0 ? null : under(line, originOf(truth, frame) - frame.page, originOf(truth, frame) + BOARD.width + frame.pad, spots[truth], GROUND),
  };
}

const draw = (points: readonly Point[]) => (points.length > 1 ? `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}` : '');
export const dotsOf = (points: readonly Point[], radius: number) =>
  points.map(([x, y]) => `M${round(x - radius)} ${round(y)}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0`).join('');
export const pathOf = draw;

/** Half of the widest stroke, and a little. */
const EDGE = 8;

function boxAround(points: readonly Point[], x: number, width: number, floor = -Infinity): Box {
  const heights = points.map(([, y]) => y);
  const y = Math.floor(Math.min(...heights) - EDGE);
  return { x, y, width, height: Math.ceil(Math.max(...heights, floor) + EDGE) - y };
}

/** The line from `from` to `to`, with the points just outside, so that pieces meet. */
function within(line: readonly Point[], from: number, to: number): Point[] {
  return line.filter(([x], index) => (line[index + 1]?.[0] ?? x) >= from && (line[index - 1]?.[0] ?? x) <= to);
}

function tileOf(page: PageId, at: number, piece: readonly Point[], line: readonly Point[], frame: Frame): Tile {
  const [from, to] = [at * frame.page, (at + 1) * frame.page];
  const points = within(line, from, to);
  const origin = originOf(at, frame);
  const isGoal = page === 'goal';
  const today = piece[piece.length - 1][0];
  const floor = heightOf(100);
  return {
    // In sight the line may be anywhere between its highest and lowest point.
    box: boxAround(points.filter(([x]) => x > from - 40 && x < to + 40), from, frame.page, isGoal ? floor : undefined),
    line: draw(isGoal ? piece.slice(0, -1) : points),
    later: isGoal ? draw(points.filter(([x]) => x >= today)) : '',
    area: isGoal ? `${draw([...piece.slice(0, -1), [today, heightOf(TODAY.open)]])}V${floor}H${round(piece[0][0])}Z` : '',
    route: page === 'walk' ? draw(piece) : '',
    bar: page === 'gym' ? `M${round(origin + 62)} ${BAR_Y}H${round(origin + 332)}` : '',
    dots: isGoal ? dotsOf(piece.slice(0, -1), 4) : page === 'friends' ? dotsOf(piece.slice(0, -1), 4.5) : '',
  };
}

/** The strip under the line from `from` to `to`, no deeper than its lowest point. Right of `end` it stays at `level`, as the line leaves for the next page. */
function under(line: readonly Point[], from: number, to: number, end: number, level: number): { box: Box; path: string } {
  const points = within(line, from, to).map(([x, y]): Point => [clamp(x, from, to), x > end ? level : y]);
  const box = boxAround(points, from, to - from);
  return { box, path: `${draw(points)}V${box.y + box.height}H${round(from)}Z` };
}

/** The height of the line at `x`. */
export function heightAt(line: readonly Point[], x: number): number {
  const last = line.length - 1;
  if (x <= line[0][0]) return line[0][1];
  if (x >= line[last][0]) return line[last][1];
  let [low, high] = [0, last];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (line[middle][0] <= x) low = middle;
    else high = middle;
  }
  const [[ax, ay], [bx, by]] = [line[low], line[high]];
  return between(ay, by, (x - ax) / (bx - ax || 1));
}

/** What an animation reads the line's height from: places that only go up, as `Animated` wants them, in dp. */
export function samplesOf(line: readonly Point[], scale: number, height: (y: number) => number = (y) => y * scale): { inputRange: number[]; outputRange: number[] } {
  const rising = line.filter(([x], index) => index === 0 || x > line[index - 1][0]);
  return { inputRange: rising.map(([x]) => x * scale), outputRange: rising.map(([, y]) => height(y)) };
}

// ---- The small line at the top ----

export const MINI = { width: 190, height: 48, left: 12, right: 178 } as const;
const MINI_POINTS = 190;

export interface Mini {
  path: string;
  /** From a place in the world, in its own units, to one in the small line. */
  x: (x: number) => number;
  y: (y: number) => number;
  end: Point;
}

export function miniOf({ line }: Story): Mini {
  const [first] = line[0];
  const [last, lastY] = line[line.length - 1];
  const x = (place: number) => between(MINI.left, MINI.right, clamp((place - first) / (last - first)));
  const y = (height: number) => 12 + clamp((height - 80) / 400) * 24;
  const points = Array.from({ length: MINI_POINTS }, (_, index): Point => {
    const place = between(first, last, index / (MINI_POINTS - 1));
    return [x(place), y(heightAt(line, place))];
  });
  return { path: draw(points), x, y, end: [MINI.right, y(lastY)] };
}

/** The page whose place on the small line is nearest to a tap. */
export function pageAt({ spots }: Story, mini: Mini, tapped: number): number {
  const away = spots.map((spot) => Math.abs(mini.x(spot) - tapped));
  return away.indexOf(Math.min(...away));
}

// ---- The line of the last page: what the picks could add ----

/** Dotted steps from today's 100 up to what the picked goals are worth, in dp on the paper. */
export function promiseOf(picked: number, { width, paperBase, paperHeight }: Frame): Point[] {
  if (!picked) return [];
  const across = Math.min(34, (width - 130) / picked);
  const up = Math.min(13, (paperHeight - 52) / picked);
  return Array.from({ length: picked + 1 }, (_, index) => [40 + index * across, paperBase - index * up]);
}
