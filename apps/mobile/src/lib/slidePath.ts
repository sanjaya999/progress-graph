/** Where a pill or an underline stands between its resting places. Free of React Native, so it runs under `node --test`. */

export interface Edges {
  left: number;
  right: number;
}

/** Enough straight pieces between two places that the curve looks smooth. */
const PIECES = 16;

export interface SlidePath {
  /** Positions from 0, the first place, to the last; halves stand between two. An `inputRange`. */
  at: number[];
  /** The edges at each of them. */
  left: number[];
  right: number[];
}

/** The way through `stops`, `reach` longer halfway between two of them. */
export function slidePath(stops: readonly Edges[], reach: number): SlidePath {
  const path: SlidePath = { at: [], left: [], right: [] };
  const add = (at: number, { left, right }: Edges) => {
    path.at.push(at);
    path.left.push(left);
    path.right.push(right);
  };
  stops.forEach((stop, index) => {
    add(index, stop);
    const next = stops[index + 1];
    for (let piece = 1; next && piece < PIECES; piece++) {
      const part = piece / PIECES;
      const extra = (reach * Math.sin(Math.PI * part)) / 2;
      add(index + part, {
        left: stop.left + (next.left - stop.left) * part - extra,
        right: stop.right + (next.right - stop.right) * part + extra,
      });
    }
  });
  // An animation needs two places, also where there is nowhere to go.
  if (stops.length === 1) add(1, stops[0]);
  return path;
}

/** Where a finger that moved `dx` from place `from` has taken the pill, within the row's `count` places `step` apart. */
export const slidTo = (from: number, dx: number, step: number, count: number) =>
  Math.max(0, Math.min(count - 1, from + dx / step));
