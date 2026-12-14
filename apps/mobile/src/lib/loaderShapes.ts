/**
 * Geometry for the Material 3 Expressive loading indicator: a shape that morphs
 * through soft polygons while it turns. Every shape is a radius per angle sampled
 * at the same angles, so morphing is a plain blend of two radius lists.
 */

export const SAMPLES = 96;

type Radius = (angle: number) => number;

const lobes =
  (count: number, depth: number): Radius =>
  (a) =>
    1 - depth * (1 - Math.cos(count * a)) * 0.5;

/** A capsule twice as wide as it is tall, measured along each ray. */
const pill: Radius = (a) => {
  const halfLength = 0.5;
  const radius = 0.5;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  // Ray from the centre against the straight sides, else the round ends.
  if (Math.abs(dy) > 1e-9) {
    const t = radius / Math.abs(dy);
    if (Math.abs(dx * t) <= halfLength) return t;
  }
  const cx = dx >= 0 ? halfLength : -halfLength;
  const b = dx * cx;
  const c = cx * cx - radius * radius;
  return b + Math.sqrt(b * b - c);
};

const oval: Radius = (a) => {
  const w = 1;
  const h = 0.78;
  return (w * h) / Math.hypot(h * Math.cos(a), w * Math.sin(a));
};

/** Material's loading sequence: soft burst, 9-sided cookie, pentagon, pill, sunny, 4-sided cookie, oval. */
const SHAPES: Radius[] = [lobes(10, 0.2), lobes(9, 0.12), lobes(5, 0.16), pill, lobes(8, 0.1), lobes(4, 0.2), oval];

function sample(shape: Radius): number[] {
  const radii = Array.from({ length: SAMPLES }, (_, i) => shape((i / SAMPLES) * Math.PI * 2));
  const max = Math.max(...radii);
  return radii.map((r) => r / max);
}

export const SHAPE_RADII: number[][] = SHAPES.map(sample);

/**
 * An under-damped spring from 0 to 1 over `t` in [0, 1]: a little
 * overshoot, settled by the end, as Material's expressive motion springs do.
 */
export function spring(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const zeta = 0.55;
  const omega = 11;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const x = t;
  const value =
    1 - Math.exp(-zeta * omega * x) * (Math.cos(damped * x) + ((zeta * omega) / damped) * Math.sin(damped * x));
  // Pin the end so each morph lands exactly on its shape.
  return value + (1 - value) * x ** 6;
}

/** Time each shape is shown before the next, including the morph. */
export const STEP_MS = 650;
/** Part of each step spent morphing. */
const MORPH = 0.75;

export interface Frame {
  from: number;
  to: number;
  /** 0 to about 1.1: the spring's progress from `from` to `to`. */
  mix: number;
  /** Radians. */
  rotation: number;
}

/** The frame `elapsed` ms into the animation: which two shapes, how far between, and the turn. */
export function frameAt(elapsed: number): Frame {
  const step = Math.floor(elapsed / STEP_MS);
  const within = (elapsed % STEP_MS) / STEP_MS;
  const mix = spring(within / MORPH);
  // A slow constant turn plus a quarter turn sprung with each morph.
  const rotation = (elapsed / 1000) * Math.PI * 0.5 + (step + mix) * (Math.PI / 2);
  return { from: step % SHAPES.length, to: (step + 1) % SHAPES.length, mix, rotation };
}

/** The SVG path for a frame, centred in a `size` box, with room for the spring's overshoot. */
export function framePath(frame: Frame, size: number): string {
  const a = SHAPE_RADII[frame.from];
  const b = SHAPE_RADII[frame.to];
  const half = size / 2;
  const scale = half * 0.88;
  let d = '';
  for (let i = 0; i < SAMPLES; i++) {
    const r = (a[i] + (b[i] - a[i]) * frame.mix) * scale;
    const angle = (i / SAMPLES) * Math.PI * 2 + frame.rotation;
    d += `${i ? 'L' : 'M'}${(half + r * Math.cos(angle)).toFixed(2)} ${(half + r * Math.sin(angle)).toFixed(2)}`;
  }
  return `${d}Z`;
}
