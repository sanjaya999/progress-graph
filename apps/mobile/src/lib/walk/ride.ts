/**
 * Whether the phone counted steps during a walk, and whether a walk was really a ride.
 *
 * The recorder only stores a number of steps, so 0 alone could also mean that nothing counted.
 * `stepsCounted` is noted by the app itself. Walks saved before it existed say nothing, keep their
 * estimate and are never taken for a ride.
 */
import type { WalkRecord } from './types.ts';

/** Short walks are left alone: a few hundred metres with a slow GPS or a late counter prove nothing. */
export const RIDE_MIN_DISTANCE_M = 1_000;
/**
 * 7.2 km/h, about where people change from walking to running. Slower than this a missing count is
 * the counter's fault (a bag, a pram, a trolley), and running shakes any phone enough to be counted.
 */
export const RIDE_MIN_SPEED_MPS = 2;
/**
 * The longest believable distance per counted step. The fastest 100 m ever run took about 41 steps,
 * 2.44 m each, and a runner takes about 1.3 m. This also covers a counter that missed two of three steps.
 */
export const RIDE_MIN_M_PER_STEP = 4;

/**
 * True when the counter ran for the whole walk, false when it never did, undefined when that is not
 * known, such as when it was allowed halfway. `null` means nobody looked.
 */
export function countedDuringWalk(atStart: boolean | null, atEnd: boolean | null, steps: number): boolean | undefined {
  if (atStart === true && atEnd === true) return true;
  return atStart === false && atEnd === false && steps === 0 ? false : undefined;
}

type RideFacts = Pick<WalkRecord, 'source' | 'stepsCounted' | 'confirmedWalk' | 'distanceM' | 'movingMs' | 'steps'>;

/** Far more ground than the counted steps can cover, and faster than walking. */
export function isRide(walk: RideFacts): boolean {
  if (walk.source !== 'app' || walk.stepsCounted !== true || walk.confirmedWalk) return false;
  if (walk.distanceM < RIDE_MIN_DISTANCE_M || walk.movingMs <= 0) return false;
  return walk.distanceM / (walk.movingMs / 1000) > RIDE_MIN_SPEED_MPS && walk.distanceM > walk.steps * RIDE_MIN_M_PER_STEP;
}

/** The walks that count toward goals, totals and best efforts. */
export const realWalks = <Walk extends RideFacts & { deletedAt: number | null }>(walks: readonly Walk[]): Walk[] =>
  walks.filter((walk) => walk.deletedAt === null && !isRide(walk));
