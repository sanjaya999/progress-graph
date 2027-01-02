/** Where the pill of the note switch stands while the pages slide. Free of React Native, so it runs under `node --test`. */

/** How much longer the pill gets halfway. */
const REACH = 30;
/** Enough straight pieces that the curve looks smooth. */
const PIECES = 16;

export interface PillPath {
  /** Scroll positions of the pager. */
  scroll: number[];
  /** The pill's edges at each, from the left of the switch's inside. */
  left: number[];
  right: number[];
}

/** `page` is one page's width, `half` one side of the switch. */
export function pillPath(page: number, half: number): PillPath {
  const slides = Array.from({ length: PIECES + 1 }, (_, index) => index / PIECES);
  const reach = (slide: number) => REACH * Math.sin(Math.PI * slide) * (1 - Math.abs(slide - 0.5) * 0.4);
  return {
    scroll: slides.map((slide) => slide * page),
    left: slides.map((slide) => slide * half - reach(slide) / 2),
    right: slides.map((slide) => (slide + 1) * half + reach(slide) / 2),
  };
}

/** Where the pager goes when a finger drags the switch by `dx`, and the side it settles on. */
export const draggedTo = (from: number, dx: number, page: number, half: number) =>
  Math.max(0, Math.min(page, from + (dx * page) / half));
export const nearestSide = (scroll: number, page: number): 0 | 1 => (scroll * 2 >= page ? 1 : 0);
