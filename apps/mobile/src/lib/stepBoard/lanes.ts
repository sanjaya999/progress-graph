/** The leaderboard as lanes: how long each is, where its name fits, and the reader's place in words. No React Native in here. */
import { formatNumber } from '../numbers.ts';

export interface LaneRow {
  name: string;
  steps: number;
  rank: number;
  isMe: boolean;
}

/** The least a lane shows: its face in its round end. */
const SHORTEST = 44;
/** Room beside the longest lane for its number. */
const NUMBER = 78;
/** The face, and the free room around the name. */
const AROUND = 62;
const LETTER = 9;

export interface Lane {
  width: number;
  /** The name stands in the lane, or beside it. */
  isInside: boolean;
}

/** `width` is what a row has; `most` the steps of whoever leads. */
export function laneOf({ name, steps, rank }: LaneRow, most: number, width: number): Lane {
  const lane = Math.round(Math.max(SHORTEST, most > 0 ? (steps / most) * (width - NUMBER) : 0));
  return { width: lane, isInside: lane >= AROUND + (String(rank).length + 1 + name.length) * LETTER };
}

/** The first few rows, with the reader among them. */
export function lanesAtHome<Row extends LaneRow>(rows: readonly Row[], count = 3): Row[] {
  const me = rows.findIndex((row) => row.isMe);
  return me < count ? rows.slice(0, count) : [...rows.slice(0, count - 1), rows[me]];
}

/** How far the reader is from the next one, such as "6,270 behind Mira"; empty when they are not in `rows`. */
export function gapToNext(rows: readonly LaneRow[]): string {
  const me = rows.find((row) => row.isMe);
  if (!me) return '';
  const others = rows.filter((row) => !row.isMe);
  if (others.length === 0) return 'nobody else yet';
  const level = others.find((row) => row.steps === me.steps);
  if (level) return `level with ${level.name}`;
  const ahead = others.filter((row) => row.steps > me.steps).sort((a, b) => a.steps - b.steps)[0];
  if (ahead) return `${formatNumber(ahead.steps - me.steps)} behind ${ahead.name}`;
  const next = others.reduce((top, row) => (row.steps > top.steps ? row : top));
  return `${formatNumber(me.steps - next.steps)} ahead of ${next.name}`;
}
