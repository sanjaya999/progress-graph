/** Shapes the chat and Compare draw. Pure, so they are tested without a screen. */

export interface Point {
  x: number;
  y: number;
}

/** A smooth line through every point that never rises above or falls below them (monotone cubic). */
export function smoothPath(points: readonly Point[]): string {
  const count = points.length;
  if (count === 0) return '';
  const start = `M${fixed(points[0].x)} ${fixed(points[0].y)}`;
  if (count === 1) return start;

  const slopes = points.slice(1).map((point, i) => (point.y - points[i].y) / (point.x - points[i].x || 1));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === count - 1) return slopes[count - 2];
    const [before, after] = [slopes[i - 1], slopes[i]];
    // Flat at every peak and dip; the harmonic mean elsewhere keeps the curve between its points.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  const curves = points.slice(1).map((point, i) => {
    const from = points[i];
    const third = (point.x - from.x) / 3;
    return `C${fixed(from.x + third)} ${fixed(from.y + tangents[i] * third)} ${fixed(point.x - third)} ${fixed(point.y - tangents[i + 1] * third)} ${fixed(point.x)} ${fixed(point.y)}`;
  });
  return [start, ...curves].join(' ');
}

const fixed = (value: number) => Math.round(value * 100) / 100;

/** Moves positions apart until none is closer than `gap`, keeping their order and staying in range. */
export function spread(values: readonly number[], gap: number, min: number, max: number): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  // Too many to fit: share the room evenly.
  const step = order.length > 1 ? Math.min(gap, (max - min) / (order.length - 1)) : gap;
  const placed = order.map((i) => Math.min(max, Math.max(min, values[i])));
  for (let i = 1; i < placed.length; i++) placed[i] = Math.max(placed[i], placed[i - 1] + step);
  // Whatever was pushed past the end pushes the ones before it back.
  let ceiling = max;
  for (let i = placed.length - 1; i >= 0; i--) {
    placed[i] = Math.min(placed[i], ceiling);
    ceiling = placed[i] - step;
  }
  const out = new Array<number>(values.length);
  order.forEach((index, i) => {
    out[index] = placed[i];
  });
  return out;
}

export interface Tile {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TileGrid {
  width: number;
  height: number;
  tiles: Tile[];
  /** Pictures behind the last tile. */
  more: number;
}

/** Up to four pictures in a neat block `width` wide. One picture keeps its own shape within limits. */
export function mediaGrid(count: number, width: number, aspect = 1, gap = 3): TileGrid {
  if (count <= 1) {
    const shape = Math.min(2, Math.max(0.6, aspect || 1));
    const tall = Math.min(width / shape, width * 1.25);
    const wide = Math.min(width, tall * shape);
    return { width: wide, height: tall, tiles: count === 1 ? [{ left: 0, top: 0, width: wide, height: tall }] : [], more: 0 };
  }
  const half = (width - gap) / 2;
  if (count === 2) {
    const height = half * 1.25;
    return { width, height, tiles: [0, 1].map((i) => ({ left: i * (half + gap), top: 0, width: half, height })), more: 0 };
  }
  if (count === 3) {
    const big = (width - gap) * 0.62;
    const small = width - gap - big;
    const height = width * 0.8;
    const row = (height - gap) / 2;
    return {
      width,
      height,
      tiles: [
        { left: 0, top: 0, width: big, height },
        { left: big + gap, top: 0, width: small, height: row },
        { left: big + gap, top: row + gap, width: small, height: row },
      ],
      more: 0,
    };
  }
  return {
    width,
    height: width,
    tiles: [0, 1, 2, 3].map((i) => ({ left: (i % 2) * (half + gap), top: Math.floor(i / 2) * (half + gap), width: half, height: half })),
    more: count - 4,
  };
}

/** The recorder's decibels as loudness from 0 to 1. Speech sits between about -50 and 0. */
export const loudness = (decibels: number) => Math.min(1, Math.max(0, (decibels + 50) / 50));

/** Any number of readings as `bars` levels from 0 to 31, the loudest reading of each stretch. */
export function waveform(levels: readonly number[], bars = 48): number[] {
  const count = Math.min(bars, levels.length);
  return Array.from({ length: count }, (_, i) => {
    const stretch = levels.slice(Math.floor((i * levels.length) / count), Math.floor(((i + 1) * levels.length) / count));
    return Math.round(Math.max(...stretch) * 31);
  });
}

/** One upright stroke per level, centred, as a single path. */
export function wavePath(levels: readonly number[], width: number, height: number, stroke: number): string {
  const step = levels.length > 1 ? (width - stroke) / (levels.length - 1) : 0;
  return levels
    .map((level, i) => {
      const share = Math.min(1, Math.max(0, level / 31 || 0));
      const half = Math.max(0.5, ((height - stroke) * share) / 2);
      return `M${fixed(stroke / 2 + i * step)} ${fixed(height / 2 - half)}V${fixed(height / 2 + half)}`;
    })
    .join('');
}
