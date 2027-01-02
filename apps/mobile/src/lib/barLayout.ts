/** Where everything in the bottom bar stands. Free of React Native, so it runs under `node --test`. */

/** A side of the square icons. */
export const BAR_ICON = 24;
export const BAR_HEIGHT = 76;
/** Between the bar's edge and what is in it. */
export const BAR_INSET = 6;
export const BAR_PILL = { width: 58, height: 32 } as const;
/** Between the pill and the name under it. */
export const BAR_GAP = 3;
/** The size of a name. */
export const BAR_NAME = 12;

/** The longest name, in bold at `BAR_NAME`, with air on both sides. */
const NAME_ROOM = 60;
/** The most a name grows with the phone's text. */
const MOST_GROWTH = 1.3;

export interface BarLayout {
  /** Every tab is as wide as the others. */
  cell: number;
  pill: number;
  /** The pill's left edge under each tab. */
  lefts: number[];
  /** A name's size, smaller only where the bar is narrow, and how far it may follow the phone's text size. */
  name: { size: number; growth: number };
}

/** `inner` is the bar's width inside its edge. */
export function barLayout(inner: number, count: number): BarLayout {
  const cell = inner / count;
  const pill = Math.min(BAR_PILL.width, cell - 2);
  const room = cell / NAME_ROOM;
  return {
    cell,
    pill,
    lefts: Array.from({ length: count }, (_, index) => cell * index + (cell - pill) / 2),
    name: { size: BAR_NAME * Math.min(1, room), growth: Math.max(1, Math.min(MOST_GROWTH, room)) },
  };
}
