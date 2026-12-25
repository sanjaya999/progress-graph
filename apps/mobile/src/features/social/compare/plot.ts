/** Where Compare's lines run. Pure. Everyone starts from one point and fans out from it. */
import { DUEL_BASELINE } from '@progress-graph/core';

import { smoothPath, spread } from '../geometry.ts';
import type { Point } from '../geometry.ts';

export interface PlotBox {
  width: number;
  height: number;
  /** Clear of the edges, for half a face at each end of a line. */
  inset: { top: number; bottom: number; left: number; right: number };
}

export interface PlotLine {
  userId: string;
  points: Point[];
  path: string;
  /** Where the face stands; moved off the line's end when faces would overlap. */
  face: Point;
}

export interface Plot {
  lines: PlotLine[];
  baseline: number;
  /** The x of each day. */
  days: number[];
}

/** Room above and below, so two level lines still sit in the middle. */
const LEAST_SPAN = 20;

export function plotLines(players: ReadonlyArray<{ userId: string; points: readonly number[] }>, slots: number, box: PlotBox, faceGap: number): Plot {
  const { width, height, inset } = box;
  const values = [DUEL_BASELINE, ...players.flatMap((player) => player.points)];
  const middle = (Math.max(...values) + Math.min(...values)) / 2;
  const span = Math.max(LEAST_SPAN, Math.max(...values) - Math.min(...values));
  const top = inset.top;
  const bottom = height - inset.bottom;
  const y = (value: number) => (top + bottom) / 2 - ((value - middle) / span) * (bottom - top);
  const x = (index: number) => inset.left + ((index + 1) / Math.max(1, slots)) * (width - inset.left - inset.right);

  const traced = players.map((player) => ({
    userId: player.userId,
    points: [{ x: inset.left, y: y(DUEL_BASELINE) }, ...player.points.map((value, index) => ({ x: x(index), y: y(value) }))],
  }));
  const ends = traced.map((line) => line.points[line.points.length - 1]);
  const ys = spread(ends.map((end) => end.y), faceGap, top, bottom);
  return {
    lines: traced.map((line, index) => ({ ...line, path: smoothPath(line.points), face: { x: ends[index].x, y: ys[index] } })),
    baseline: y(DUEL_BASELINE),
    days: Array.from({ length: slots }, (_, index) => x(index)),
  };
}

/** The day nearest a finger, among those that have a value. */
export function nearestDay(days: readonly number[], x: number, count: number): number {
  let best = 0;
  for (let index = 1; index < Math.min(count, days.length); index++) {
    if (Math.abs(days[index] - x) < Math.abs(days[best] - x)) best = index;
  }
  return best;
}
