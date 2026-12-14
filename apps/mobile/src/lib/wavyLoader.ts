/**
 * Geometry for Material 3 Expressive's indeterminate circular wavy progress indicator:
 * a round-capped arc whose edge follows a sine wave, growing and shrinking as it spins,
 * with a flat track drawn round the rest of the circle behind a small gap.
 */

/** One indeterminate cycle: the head runs ahead, then the tail catches up. */
export const CYCLE_MS = 1333;
/** Longest the arc gets, and its length while the tail catches up, in degrees. */
const MAX_SWEEP = 270;
const MIN_SWEEP = 12;
/** Gap between the arc's ends and the track, in degrees, beyond the round caps. */
const GAP = 14;

/** Material's emphasized easing, approximated as a cubic ease-in-out. */
export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export interface Arc {
  /** Degrees, clockwise from 12 o'clock. */
  start: number;
  sweep: number;
  /** Radians: how far the wave has travelled along the arc. */
  phase: number;
}

export function arcAt(elapsed: number): Arc {
  const cycle = Math.floor(elapsed / CYCLE_MS);
  const p = (elapsed % CYCLE_MS) / CYCLE_MS;
  const head = ease(p / 0.5) * (MAX_SWEEP - MIN_SWEEP);
  const tail = ease((p - 0.5) / 0.5) * (MAX_SWEEP - MIN_SWEEP);
  // Each cycle starts where the last one's tail stopped, plus a steady spin.
  const offset = cycle * (MAX_SWEEP - MIN_SWEEP) + (elapsed / 1000) * 120;
  return { start: (offset + tail) % 360, sweep: MIN_SWEEP + head - tail, phase: (elapsed / 1000) * Math.PI * 2 };
}

export interface WavyGeometry {
  size: number;
  stroke: number;
  /** Height of the wave from the centre line; 0 draws a plain ring. */
  amplitude: number;
  /** Length of one wave along the circle. */
  wavelength: number;
}

/** Material's proportions at 48 dp: 4 dp stroke, 1.6 dp waves every 15 dp. Small sizes go flat. */
export function geometry(size: number): WavyGeometry {
  const scale = size / 48;
  return { size, stroke: 4 * scale, amplitude: size >= 36 ? 1.6 * scale : 0, wavelength: 15 * scale };
}

const point = (cx: number, r: number, degrees: number) => {
  const a = ((degrees - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cx + r * Math.sin(a)];
};

const fmt = (n: number) => n.toFixed(2);

/** The wavy arc as an open polyline path. */
export function arcPath(arc: Arc, g: WavyGeometry): string {
  const cx = g.size / 2;
  const radius = cx - g.stroke / 2 - g.amplitude;
  const length = (arc.sweep / 360) * 2 * Math.PI * radius;
  const steps = Math.max(8, Math.ceil(arc.sweep / 3));
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const along = (i / steps) * length;
    const r = radius + g.amplitude * Math.sin((along / g.wavelength) * Math.PI * 2 - arc.phase);
    const [x, y] = point(cx, r, arc.start + (i / steps) * arc.sweep);
    d += `${i ? 'L' : 'M'}${fmt(x)} ${fmt(y)}`;
  }
  return d;
}

/** The flat track round the rest of the circle, or '' when the arc leaves no room for it. */
export function trackPath(arc: Arc, g: WavyGeometry): string {
  const cx = g.size / 2;
  const radius = cx - g.stroke / 2 - g.amplitude;
  // The round caps reach half a stroke past each end.
  const cap = ((g.stroke / 2) / (2 * Math.PI * radius)) * 360;
  const sweep = 360 - arc.sweep - 2 * (GAP + cap);
  if (sweep <= 1) return '';
  const from = arc.start + arc.sweep + GAP + cap;
  const [x1, y1] = point(cx, radius, from);
  const [x2, y2] = point(cx, radius, from + sweep);
  return `M${fmt(x1)} ${fmt(y1)}A${fmt(radius)} ${fmt(radius)} 0 ${sweep > 180 ? 1 : 0} 1 ${fmt(x2)} ${fmt(y2)}`;
}
