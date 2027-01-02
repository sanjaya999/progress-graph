/** The badge shapes as SVG paths in a box of 100 by 100 around 0,0. Free of React Native, so it runs under `node --test`. */

/** Their `viewBox`. */
export const SHAPE_BOX = '-50 -50 100 100';
/** How far a shape reaches from its middle. */
const REACH = 49;
/** Straight pieces per bump: enough that none shows at the size of a cover's badge. */
const PIECES = 16;

/** A soft round shape with `bumps` waves; `depth` is how deep they go. */
function wavy(bumps: number, depth: number): string {
  const count = bumps * PIECES;
  const points = Array.from({ length: count }, (_, index) => {
    const turn = (index / count) * 2 * Math.PI;
    const reach = (REACH / (1 + depth)) * (1 + depth * Math.cos(bumps * turn));
    return `${(reach * Math.sin(turn)).toFixed(1)} ${(-reach * Math.cos(turn)).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}

export const SHAPES = {
  /** Complete, and nothing else. */
  sun: wavy(12, 0.06),
  /** In progress, or a tag. */
  clover: wavy(6, 0.075),
  /** A rest day, or low priority. */
  circle: `M${-REACH} 0a${REACH} ${REACH} 0 1 0 ${2 * REACH} 0a${REACH} ${REACH} 0 1 0 ${-2 * REACH} 0Z`,
} as const;

export type ShapeName = keyof typeof SHAPES;

/** How full a badge is, from 0 to 1: `done` of `total`, and empty when there is nothing to do. */
export const levelOf = (done: number, total: number) => (total > 0 ? Math.max(0, Math.min(1, done / total)) : 0);
