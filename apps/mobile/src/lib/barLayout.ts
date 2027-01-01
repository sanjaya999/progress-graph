/** Where everything in the bottom bar stands for a given tab. Free of React Native, so it runs under `node --test`. */

/** A side of the square icons. */
export const BAR_ICON = 24;
export const BAR_HEIGHT = 64;
/** Between the bar's edge and the pill. */
export const BAR_INSET = 8;
/** Between an icon and its name. */
export const BAR_GAP = 8;
/** Between the pill's edge and what it holds. */
const PILL_PADDING = 15;
/** The least a tab without its name takes, so it stays easy to hit. */
const MIN_CELL = 44;

export interface BarLayout {
  /** The pill's edges, from the left of the bar's inside. */
  left: number;
  right: number;
  /** Each icon's left edge. */
  icons: number[];
  /** Each tab's touch width, in order. */
  cells: number[];
}

/** The chosen tab takes its name's width; the others share what is left. */
export function barLayout(inner: number, labels: readonly number[], active: number): BarLayout {
  const others = labels.length - 1;
  const wanted = BAR_ICON + BAR_GAP + labels[active] + 2 * PILL_PADDING;
  const chosen = others === 0 ? inner : Math.min(wanted, inner - others * MIN_CELL);
  const rest = others === 0 ? 0 : (inner - chosen) / others;
  const cells = labels.map((_, index) => (index === active ? chosen : rest));
  const left = active * rest;
  return {
    left,
    right: left + chosen,
    icons: cells.map((_, index) =>
      index === active
        ? left + PILL_PADDING
        : index * rest + (index > active ? chosen - rest : 0) + (rest - BAR_ICON) / 2),
    cells,
  };
}
