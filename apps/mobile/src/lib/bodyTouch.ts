/** Which muscle a finger is on. Free of React Native, so it runs under `node --test`. */
import type { BodyView, Muscle } from './body.ts';

type Point = readonly [x: number, y: number];
type Shape = Point[];

/** Straight pieces per curve: plenty for a fingertip. */
const PIECES = 4;
/** How far beside a muscle a finger may be, in the units of the drawing. Forearms are thin. */
const REACH = 7;

/** The closed outlines of a path that is made of M, L, Q, C and Z, as all of the body's are. */
export function outlinesOf(path: string): Shape[] {
  const shapes: Shape[] = [];
  let shape: Shape = [];
  for (const [, command, rest] of path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const numbers = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const points: Point[] = Array.from({ length: numbers.length / 2 }, (_, index) => [numbers[2 * index], numbers[2 * index + 1]]);
    if (command === 'M') shapes.push((shape = [...points]));
    else if (command === 'L') shape.push(...points);
    else if (command !== 'Z') {
      const size = command === 'Q' ? 2 : 3;
      for (let from = 0; from + size <= points.length; from += size) {
        const control = [shape[shape.length - 1], ...points.slice(from, from + size)];
        for (let piece = 1; piece <= PIECES; piece++) shape.push(along(control, piece / PIECES));
      }
    }
  }
  return shapes;
}

/** The point at `part` of a curve, by halving its control points (de Casteljau). */
function along(control: readonly Point[], part: number): Point {
  let points = control;
  while (points.length > 1) points = points.slice(1).map(([x, y], index) => [points[index][0] + (x - points[index][0]) * part, points[index][1] + (y - points[index][1]) * part]);
  return points[0];
}

/** How far a place is from a shape; 0 inside it. */
function distance(shape: Shape, x: number, y: number): number {
  let inside = false;
  let nearest = Infinity;
  for (let index = 0, before = shape.length - 1; index < shape.length; before = index++) {
    const [ax, ay] = shape[index];
    const [bx, by] = shape[before];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const part = length ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) : 0;
    nearest = Math.min(nearest, Math.hypot(x - ax - part * (bx - ax), y - ay - part * (by - ay)));
  }
  return inside ? 0 : nearest;
}

const shapesOf = new WeakMap<BodyView, Array<[Muscle, Shape[]]>>();

/** The muscle at a place in the drawing, or the nearest one within reach of a fingertip. */
export function muscleAt(view: BodyView, x: number, y: number): Muscle | null {
  let shapes = shapesOf.get(view);
  if (!shapes) shapesOf.set(view, (shapes = view.parts.map((part) => [part.muscle, outlinesOf(part.path)])));
  let found: Muscle | null = null;
  let best = REACH;
  for (const [muscle, outlines] of shapes) {
    for (const outline of outlines) {
      const away = distance(outline, x, y);
      if (away < best) [best, found] = [away, muscle];
    }
  }
  return found;
}
