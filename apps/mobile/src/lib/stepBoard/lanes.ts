/** The leaderboard: how long each bar is, who is on the Walk page, and the reader's place in words. No React Native in here. */
import { formatNumber } from '../numbers.ts';

export interface LaneRow {
  name: string;
  steps: number;
  rank: number;
  isMe: boolean;
}

/** How much of the bar somebody's steps fill, from 0 to 1. `most` are the steps of whoever leads. */
export const shareOf = (steps: number, most: number): number => (most > 0 ? Math.max(0, Math.min(1, steps / most)) : 0);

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
