/**
 * Pure GPS track cleaning, elevation smoothing, splits, pace, simplification,
 * privacy trimming, streaks and best-effort math.
 * Free of React and native code so every edge case is unit-tested under node --test.
 */
import { addDays } from '../../../../../packages/core/src/periods.ts';
import { estimateWalkCalories } from './calories.ts';
import { encodeRoute } from './codec.ts';
import { realWalks } from './ride.ts';
import { smoothStretch } from './smooth.ts';
import type { CleanPoint, KmSplit, RawTrackPoint, WalkRecord, WalkSummary } from './types.ts';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

/** Drop points with worse horizontal accuracy than this (metres). */
export const MAX_ACCURACY_M = 35;
/** A faster jump (m/s, ~30.6 km/h) is a GPS spike, unless the phone's speed or the fixes after it say it was a ride. */
export const MAX_PLAUSIBLE_SPEED_MPS = 8.5;
/** Nothing on roads or rails is faster (m/s, ~250 km/h). */
export const MAX_RIDE_SPEED_MPS = 70;
/** A phone without a speed is riding when this many fixes move on together for this long, at least this fast. */
const RIDE_FIXES = 4;
const RIDE_MS = 10_000;
const RIDE_MPS = 5;
/** Slower than this along the smoothed track is standing still. */
export const DRIFT_SPEED_MPS = 0.35;
export const MIN_MOVE_METRES = 3;
/** Minimum smoothed vertical delta (m) before accumulating climb or descent. */
export const ELEVATION_HYSTERESIS_M = 3;
/** Fixes further apart than this are smoothed on their own. The route still joins them with a straight line. */
export const MAX_SEGMENT_GAP_SEC = 120;
/** Someone who got less far than this during such a gap was standing still. */
const GAP_MOVE_METRES = 20;
/** After this long without a point, only the time it takes to walk the distance at 1 m/s was moving. */
const LONG_STEP_MS = 20_000;
/** Maximum number of points kept in the index preview route for the walk list. */
export const MAX_PREVIEW_POINTS = 60;

/** Great-circle distance in metres between two WGS84 coordinates. */
export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const speedBetween = (a: RawTrackPoint, b: RawTrackPoint): number =>
  haversineM(a.lat, a.lng, b.lat, b.lng) / ((b.timeMs - a.timeMs) / 1000);

/** The phone's own speed comes from the satellites' Doppler shift, so a wrong position does not change it. */
function maxSpeedBetween(a: RawTrackPoint, b: RawTrackPoint): number {
  const reported = Math.max(a.speedMps || 0, b.speedMps || 0);
  return Math.min(MAX_RIDE_SPEED_MPS, Math.max(MAX_PLAUSIBLE_SPEED_MPS, reported * 1.5 + 5));
}

/** Whether fixes that looked like spikes keep moving on, as a ride does and a wrong position does not. */
function isRiding(fixes: readonly RawTrackPoint[]): boolean {
  const [first, last] = [fixes[0], fixes[fixes.length - 1]];
  return fixes.length >= RIDE_FIXES && last.timeMs - first.timeMs >= RIDE_MS && speedBetween(first, last) > RIDE_MPS;
}

/**
 * Moving time between two points of a segment. Standing still leaves no points, so a long time with
 * little distance was mostly a stop.
 */
export function movingMsBetween(distanceM: number, ms: number): number {
  return ms <= LONG_STEP_MS ? Math.max(0, ms) : Math.min(ms, distanceM * 1000);
}

/**
 * Cleans raw GPS samples:
 * - Drops invalid coordinates, poor accuracy (> MAX_ACCURACY_M) and impossible jumps.
 * - Starts a new segment only where its owner paused. GPS that was away for a while leaves a straight
 *   line that counts, so the route has no holes.
 * - Smooths the fixes and drops the points where nobody was moving, so standing still adds nothing.
 */
export function cleanTrack(raw: readonly RawTrackPoint[]): CleanPoint[] {
  const stretches: Array<{ segment: number; fixes: RawTrackPoint[] }> = [];
  let segment = -1;
  let paused = true;
  /** Too far away to follow the last fix. A spike, or the start of a ride. */
  let far: RawTrackPoint[] = [];
  for (const pt of raw) {
    if (pt.paused) {
      paused = true;
      continue;
    }
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng) || !Number.isFinite(pt.timeMs)) continue;
    if (Math.abs(pt.lat) > 90 || Math.abs(pt.lng) > 180) continue;
    if (pt.accuracyM != null && Number.isFinite(pt.accuracyM) && pt.accuracyM > MAX_ACCURACY_M) continue;

    const fixes = stretches.at(-1)?.fixes;
    const prev = fixes?.at(-1);
    if (prev && pt.timeMs < prev.timeMs) continue;
    if (!fixes || !prev || paused || pt.timeMs - prev.timeMs > MAX_SEGMENT_GAP_SEC * 1000) {
      if (!prev || paused || speedBetween(prev, pt) > MAX_RIDE_SPEED_MPS) segment++;
      stretches.push({ segment, fixes: [pt] });
      paused = false;
      far = [];
      continue;
    }
    if (pt.timeMs === prev.timeMs) continue;
    if (speedBetween(prev, pt) <= maxSpeedBetween(prev, pt)) {
      fixes.push(pt);
      far = [];
      continue;
    }
    const lastFar = far.at(-1);
    if (lastFar && pt.timeMs <= lastFar.timeMs) continue;
    if (lastFar && speedBetween(lastFar, pt) > MAX_RIDE_SPEED_MPS) far = [];
    far.push(pt);
    if (isRiding(far)) {
      fixes.push(...far);
      far = [];
    }
  }

  const kept: CleanPoint[] = [];
  for (const { segment, fixes } of stretches) {
    const smooth = smoothStretch(fixes);
    for (let i = 0; i < fixes.length; i++) {
      const { lat, lng, speedMps } = smooth[i];
      const last = kept.at(-1);
      if (last?.segment === segment) {
        const moved = haversineM(last.lat, last.lng, lat, lng);
        if (i === 0 ? moved < GAP_MOVE_METRES : speedMps < DRIFT_SPEED_MPS || moved < MIN_MOVE_METRES) continue;
      }
      const { timeMs, altitudeM } = fixes[i];
      kept.push({ lat, lng, timeMs, altitudeM: altitudeM != null && Number.isFinite(altitudeM) ? altitudeM : null, segment });
    }
  }
  return kept;
}

/** Fixes the live track still smooths, once there are too many to redo at every update. */
const LIVE_MAX = 900;
/** The newest fixes stay open to correction, and as many before them only warm the filter up. */
const LIVE_OPEN = 300;

/**
 * cleanTrack for the recording screen, which calls it at every fix. On a long walk only the last minutes
 * are smoothed again; what is older no longer changes.
 */
export function createLiveTrack(): (raw: readonly RawTrackPoint[]) => CleanPoint[] {
  let settled: CleanPoint[] = [];
  let settledUntil = -Infinity;
  let from = 0;
  let startMs = NaN;
  let fromMs = NaN;

  return (raw) => {
    if (raw[0]?.timeMs !== startMs || raw[from]?.timeMs !== fromMs) {
      settled = [];
      settledUntil = -Infinity;
      from = 0;
      startMs = fromMs = raw[0]?.timeMs ?? NaN;
    }
    const recent = cleanTrack(raw.slice(from));
    const known = settled.at(-1);
    // Each segment keeps its first point, so the last one known to both is in the same segment.
    const shift = known ? known.segment - (recent.filter((p) => p.timeMs <= settledUntil).at(-1)?.segment ?? 0) : 0;
    const open = recent.filter((p) => p.timeMs > settledUntil).map((p) => (shift ? { ...p, segment: p.segment + shift } : p));
    const all = [...settled, ...open];

    if (raw.length - from > LIVE_MAX) {
      settledUntil = raw[raw.length - LIVE_OPEN].timeMs;
      settled = all.filter((p) => p.timeMs <= settledUntil);
      from = raw.length - 2 * LIVE_OPEN;
      fromMs = raw[from].timeMs;
    }
    return all;
  };
}

/**
 * Smooths elevation per segment using a 5-point centered moving average,
 * returning one smoothed elevation (or null) per point.
 */
export function smoothElevation(points: readonly CleanPoint[], halfWindow = 2): Array<number | null> {
  const out: Array<number | null> = new Array(points.length).fill(null);
  for (let i = 0; i < points.length; i++) {
    if (points[i].altitudeM === null) continue;
    const seg = points[i].segment;
    let sum = 0;
    let count = 0;
    const start = Math.max(0, i - halfWindow);
    const end = Math.min(points.length - 1, i + halfWindow);
    for (let j = start; j <= end; j++) {
      if (points[j].segment !== seg) continue;
      const alt = points[j].altitudeM;
      if (alt !== null) {
        sum += alt;
        count++;
      }
    }
    out[i] = count > 0 ? sum / count : null;
  }
  return out;
}

/**
 * Computes elevation gain and loss from smoothed elevations using a hysteresis
 * threshold so GPS altitude jitter does not inflate climb.
 */
export function computeElevation(points: readonly CleanPoint[]): { gainM: number; lossM: number } {
  const smoothed = smoothElevation(points);
  let gainM = 0;
  let lossM = 0;
  let anchor: number | null = null;
  let anchorSeg = -1;

  for (let i = 0; i < points.length; i++) {
    const alt = smoothed[i];
    if (alt === null) continue;
    const seg = points[i].segment;
    if (anchor === null || seg !== anchorSeg) {
      anchor = alt;
      anchorSeg = seg;
      continue;
    }
    const diff = alt - anchor;
    if (diff >= ELEVATION_HYSTERESIS_M) {
      gainM += diff;
      anchor = alt;
    } else if (diff <= -ELEVATION_HYSTERESIS_M) {
      lossM += -diff;
      anchor = alt;
    }
  }

  return { gainM: Math.round(gainM * 10) / 10, lossM: Math.round(lossM * 10) / 10 };
}

/**
 * Incremental, O(1)-per-fix elevation gain tracker for the live recording screen.
 * Mirrors `computeElevation` (`smoothElevation` halfWindow = 2 + hysteresis) while
 * only scanning the active tail (`<= 310` points) once `createLiveTrack` settles
 * earlier points, so live calories agree with saved calories even on hilly 10h walks.
 */
export function createLiveElevationGain(): (points: readonly CleanPoint[]) => number {
  const HALF_WINDOW = 2;
  const OPEN_TAIL = 310;
  let firstTimeMs: number | null = null;
  let settledLen = 0;
  let settledGainM = 0;
  let settledAnchor: number | null = null;
  let settledAnchorSeg = -1;

  const smoothedAt = (points: readonly CleanPoint[], i: number): number | null => {
    const seg = points[i].segment;
    const start = Math.max(0, i - HALF_WINDOW);
    const end = Math.min(points.length - 1, i + HALF_WINDOW);
    let sum = 0;
    let count = 0;
    for (let j = start; j <= end; j++) {
      if (points[j].segment !== seg) continue;
      const alt = points[j].altitudeM;
      if (alt !== null) {
        sum += alt;
        count++;
      }
    }
    return count > 0 ? sum / count : null;
  };

  return (points: readonly CleanPoint[]): number => {
    const n = points.length;
    if (n === 0) {
      firstTimeMs = null;
      settledLen = 0;
      settledGainM = 0;
      settledAnchor = null;
      settledAnchorSeg = -1;
      return 0;
    }
    if (points[0].timeMs !== firstTimeMs || n < settledLen) {
      firstTimeMs = points[0].timeMs;
      settledLen = 0;
      settledGainM = 0;
      settledAnchor = null;
      settledAnchorSeg = -1;
    }

    const nextSettledLen = Math.max(settledLen, n - OPEN_TAIL);
    if (nextSettledLen > settledLen) {
      for (let i = settledLen; i < nextSettledLen; i++) {
        const alt = smoothedAt(points, i);
        if (alt === null) continue;
        const seg = points[i].segment;
        if (settledAnchor === null || seg !== settledAnchorSeg) {
          settledAnchor = alt;
          settledAnchorSeg = seg;
          continue;
        }
        const diff = alt - settledAnchor;
        if (diff >= ELEVATION_HYSTERESIS_M) {
          settledGainM += diff;
          settledAnchor = alt;
        } else if (diff <= -ELEVATION_HYSTERESIS_M) {
          settledAnchor = alt;
        }
      }
      settledLen = nextSettledLen;
    }

    let gainM = settledGainM;
    let anchor = settledAnchor;
    let anchorSeg = settledAnchorSeg;
    for (let i = settledLen; i < n; i++) {
      const alt = smoothedAt(points, i);
      if (alt === null) continue;
      const seg = points[i].segment;
      if (anchor === null || seg !== anchorSeg) {
        anchor = alt;
        anchorSeg = seg;
        continue;
      }
      const diff = alt - anchor;
      if (diff >= ELEVATION_HYSTERESIS_M) {
        gainM += diff;
        anchor = alt;
      } else if (diff <= -ELEVATION_HYSTERESIS_M) {
        anchor = alt;
      }
    }
    return Math.round(gainM * 10) / 10;
  };
}

/**
 * Summarises a cleaned track: distance, moving/elapsed time, average pace,
 * smoothed elevation gain/loss, 1 km splits, and estimated net calories.
 */
export function summarizeTrack(
  points: readonly CleanPoint[],
  options: { steps: number; weightKg: number | null; startedAt?: number; endedAt?: number },
): WalkSummary {
  if (points.length === 0) {
    const elapsedMs =
      options.startedAt !== undefined && options.endedAt !== undefined
        ? Math.max(0, options.endedAt - options.startedAt)
        : 0;
    return {
      distanceM: 0,
      movingMs: 0,
      elapsedMs,
      avgPaceSecPerKm: null,
      elevationGainM: 0,
      elevationLossM: 0,
      steps: Math.max(0, Math.round(options.steps)),
      caloriesKcal: options.weightKg !== null && options.weightKg > 0 ? 0 : null,
      splits: [],
    };
  }

  const smoothed = smoothElevation(points);
  let distanceM = 0;
  let movingMs = 0;

  const splits: KmSplit[] = [];
  let splitDist = 0;
  let splitMs = 0;
  let splitStartAlt: number | null = smoothed[0];
  let lastKnownAlt: number | null = smoothed[0];

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (smoothed[i] !== null) lastKnownAlt = smoothed[i];
    if (curr.segment !== prev.segment) continue;

    const segDist = haversineM(prev.lat, prev.lng, curr.lat, curr.lng);
    const segMs = movingMsBetween(segDist, curr.timeMs - prev.timeMs);

    distanceM += segDist;
    movingMs += segMs;

    // Accumulate into 1 km splits, interpolating cleanly across km boundaries.
    let remDist = segDist;
    let remMs = segMs;
    let currAlt = smoothed[i - 1] ?? lastKnownAlt;
    const endAlt = smoothed[i] ?? currAlt;

    while (splitDist + remDist >= 1000 && remDist > 0) {
      const need = 1000 - splitDist;
      const frac = need / remDist;
      const partMs = remMs * frac;
      const crossAlt = currAlt !== null && endAlt !== null ? currAlt + (endAlt - currAlt) * frac : endAlt;

      const totalSplitMs = splitMs + partMs;
      const elevDelta =
        splitStartAlt !== null && crossAlt !== null ? Math.round((crossAlt - splitStartAlt) * 10) / 10 : 0;

      splits.push({
        index: splits.length + 1,
        distanceM: 1000,
        durationMs: Math.round(totalSplitMs),
        paceSecPerKm: totalSplitMs / 1000,
        elevationDeltaM: elevDelta,
      });

      remDist -= need;
      remMs -= partMs;
      currAlt = crossAlt;
      splitDist = 0;
      splitMs = 0;
      splitStartAlt = crossAlt;
    }

    splitDist += remDist;
    splitMs += remMs;
    if (splitStartAlt === null && lastKnownAlt !== null) splitStartAlt = lastKnownAlt;
  }

  // Include final partial split if >= 50 m.
  if (splitDist >= 50 && splitMs > 0) {
    const elevDelta =
      splitStartAlt !== null && lastKnownAlt !== null ? Math.round((lastKnownAlt - splitStartAlt) * 10) / 10 : 0;
    splits.push({
      index: splits.length + 1,
      distanceM: Math.round(splitDist),
      durationMs: Math.round(splitMs),
      paceSecPerKm: (splitMs / 1000) * (1000 / splitDist),
      elevationDeltaM: elevDelta,
    });
  }

  const startedAt = options.startedAt ?? points[0].timeMs;
  const endedAt = options.endedAt ?? points[points.length - 1].timeMs;
  const elapsedMs = Math.max(movingMs, Math.max(0, endedAt - startedAt));
  const { gainM, lossM } = computeElevation(points);
  const avgPaceSecPerKm = distanceM >= 20 && movingMs > 0 ? (movingMs / 1000) / (distanceM / 1000) : null;
  const caloriesKcal = estimateWalkCalories({
    distanceM,
    movingMs,
    elevationGainM: gainM,
    weightKg: options.weightKg,
  });

  return {
    distanceM: Math.round(distanceM * 10) / 10,
    movingMs: Math.round(movingMs),
    elapsedMs: Math.round(elapsedMs),
    avgPaceSecPerKm: avgPaceSecPerKm !== null ? Math.round(avgPaceSecPerKm * 10) / 10 : null,
    elevationGainM: gainM,
    elevationLossM: lossM,
    steps: Math.max(0, Math.round(options.steps)),
    caloriesKcal,
    splits,
  };
}

/**
 * Single source of truth for live and saved walk figures:
 * - With a route (>= 2 cleaned points): distance from the cleaned track, moving
 *   time from the service (falling back to track moving time if unavailable),
 *   and average pace + calories derived consistently from those two.
 * - Without a route: distance and moving time from the service, pace and
 *   calories derived from those two.
 */
export function computeWalkMetrics(params: {
  cleanedPoints: readonly CleanPoint[];
  serviceDistanceM: number;
  serviceMovingMs: number;
  steps: number;
  weightKg: number | null;
  startedAt: number;
  endedAt: number;
  trackSummary?: WalkSummary;
  elevationGainM?: number;
}): WalkSummary {
  const { cleanedPoints, serviceDistanceM, serviceMovingMs, steps, weightKg, startedAt, endedAt } = params;
  const hasRoute = cleanedPoints.length >= 2;
  const summary =
    params.trackSummary ??
    (hasRoute ? summarizeTrack(cleanedPoints, { steps, weightKg, startedAt, endedAt }) : null);

  const distanceM = hasRoute && summary
    ? summary.distanceM
    : Math.round(Math.max(0, serviceDistanceM) * 10) / 10;
  const movingMs = serviceMovingMs > 0
    ? Math.round(serviceMovingMs)
    : summary
      ? summary.movingMs
      : 0;
  const elapsedMs = Math.max(movingMs, Math.max(0, Math.round(endedAt - startedAt)));
  const avgPaceSecPerKm =
    distanceM >= 20 && movingMs > 0 ? Math.round(((movingMs / 1000) / (distanceM / 1000)) * 10) / 10 : null;
  const elevationGainM = summary?.elevationGainM ?? params.elevationGainM ?? 0;
  const elevationLossM = summary?.elevationLossM ?? 0;
  const caloriesKcal = estimateWalkCalories({
    distanceM,
    movingMs,
    elevationGainM,
    weightKg,
  });

  return {
    distanceM,
    movingMs,
    elapsedMs,
    avgPaceSecPerKm,
    elevationGainM,
    elevationLossM,
    steps: Math.max(0, Math.round(steps)),
    caloriesKcal,
    splits: summary?.splits ?? [],
  };
}

/** Extracts the fastest full-kilometre split pace (sec/km) for the walk index. */
export function fastestKmPace(
  splits: readonly KmSplit[],
  distanceM: number,
  avgPaceSecPerKm: number | null,
): number | null {
  let best: number | null = null;
  for (const split of splits) {
    if (split.distanceM >= 990 && split.paceSecPerKm > 0) {
      if (best === null || split.paceSecPerKm < best) {
        best = Math.round(split.paceSecPerKm * 10) / 10;
      }
    }
  }
  if (best !== null) return best;
  if (distanceM >= 1000 && avgPaceSecPerKm !== null && avgPaceSecPerKm > 0) {
    return Math.round(avgPaceSecPerKm * 10) / 10;
  }
  return null;
}

/**
 * Builds a compact encoded preview route with at most `maxPoints` (default 60)
 * points so the walk list never decodes full route files.
 */
export function buildPreviewRoute(points: readonly CleanPoint[], maxPoints = MAX_PREVIEW_POINTS): string | null {
  if (points.length < 2) return null;
  let preview = simplifyForDrawing(points, 0.00005, maxPoints);
  if (preview.length > maxPoints) {
    // Hard cap via uniform sampling preserving endpoints.
    const capped: CleanPoint[] = [];
    const lastIdx = preview.length - 1;
    for (let i = 0; i < maxPoints; i++) {
      const idx = i === maxPoints - 1 ? lastIdx : Math.round((i * lastIdx) / (maxPoints - 1));
      capped.push(preview[idx]);
    }
    preview = capped;
  }
  return preview.length >= 2 ? encodeRoute(preview) : null;
}

/**
 * Current rolling pace (seconds/km) over the last `windowSec` seconds of the
 * active segment, or null if not enough recent movement.
 */
export function rollingPaceSecPerKm(points: readonly CleanPoint[], windowSec = 20): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const cutoff = last.timeMs - windowSec * 1000;
  let distM = 0;
  let firstTime = last.timeMs;

  for (let i = points.length - 1; i > 0; i--) {
    const curr = points[i];
    const prev = points[i - 1];
    if (curr.segment !== last.segment || prev.segment !== last.segment) break;
    distM += haversineM(prev.lat, prev.lng, curr.lat, curr.lng);
    firstTime = prev.timeMs;
    if (prev.timeMs <= cutoff) break;
  }

  const dtSec = (last.timeMs - firstTime) / 1000;
  if (distM < 8 || dtSec < 3) return null;
  return (dtSec / distM) * 1000;
}

/** Perpendicular distance from point P to segment AB in degree space. */
function perpDistSq(p: CleanPoint, a: CleanPoint, b: CleanPoint): number {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const px = p.lng - a.lng;
    const py = p.lat - a.lat;
    return px * px + py * py;
  }
  const t = Math.max(0, Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / lenSq));
  const projX = a.lng + t * dx;
  const projY = a.lat + t * dy;
  const ex = p.lng - projX;
  const ey = p.lat - projY;
  return ex * ex + ey * ey;
}

function douglasPeucker(pts: readonly CleanPoint[], toleranceSq: number): CleanPoint[] {
  if (pts.length <= 2) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDistSq = -1;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDistSq(pts[i], pts[start], pts[end]);
      if (d > maxDistSq) {
        maxDistSq = d;
        index = i;
      }
    }
    if (maxDistSq > toleranceSq && index > start) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const result: CleanPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) result.push(pts[i]);
  }
  return result;
}

/**
 * Simplifies a track per segment using Douglas-Peucker FOR DRAWING ONLY.
 * Never use the simplified output to calculate distance, pace or splits.
 */
export function simplifyForDrawing(
  points: readonly CleanPoint[],
  toleranceDeg = 0.00004,
  maxPoints = 350,
): CleanPoint[] {
  if (points.length <= 2) return [...points];

  const segments: CleanPoint[][] = [];
  for (const pt of points) {
    if (segments.length === 0 || segments[segments.length - 1][0].segment !== pt.segment) {
      segments.push([pt]);
    } else {
      segments[segments.length - 1].push(pt);
    }
  }

  let tol = toleranceDeg;
  let simplified = segments.flatMap((seg) => douglasPeucker(seg, tol * tol));
  while (simplified.length > maxPoints && tol < 0.01) {
    tol *= 1.6;
    simplified = segments.flatMap((seg) => douglasPeucker(seg, tol * tol));
  }
  return simplified;
}

/** The straight lines between the segments, drawn as dashes so the route stays in one piece. */
export function segmentBreaks(points: readonly CleanPoint[]): Array<[CleanPoint, CleanPoint]> {
  return points.flatMap((pt, i) => (i > 0 && points[i - 1].segment !== pt.segment ? [[points[i - 1], pt] as [CleanPoint, CleanPoint]] : []));
}

/**
 * Hides the first and last `trimM` metres of a route (default 200 m) for
 * privacy when sharing so a home address is not exposed.
 * Returns an empty array if the walk is too short (<= trimM * 2 + 100 m).
 */
export function trimRoutePrivacy(points: readonly CleanPoint[], trimM = 200): CleanPoint[] {
  if (points.length < 2) return [];
  const cum: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const step = curr.segment === prev.segment ? haversineM(prev.lat, prev.lng, curr.lat, curr.lng) : 0;
    cum[i] = cum[i - 1] + step;
  }
  const total = cum[cum.length - 1];
  if (total <= trimM * 2 + 100) return [];
  const startCutoff = trimM;
  const endCutoff = total - trimM;
  return points.filter((_, i) => cum[i] >= startCutoff && cum[i] <= endCutoff);
}

export interface ShareRouteEvaluation {
  points: CleanPoint[];
  trimmed: boolean;
  hiddenBecauseShort: boolean;
}

/**
 * Prepares a walk's route for the share card.
 * When `hideEnds` is true, trims `trimM` (default 200 m) from both ends and
 * hides the route completely if less than half of the walk remains or if only
 * tiny broken scraps survive (so a short or split walk never renders a misleading stub).
 */
export function evaluateShareRoute(
  points: readonly CleanPoint[],
  hideEnds: boolean,
  trimM = 200,
): ShareRouteEvaluation {
  if (!hideEnds) {
    return { points: [...points], trimmed: false, hiddenBecauseShort: false };
  }
  if (points.length < 2) {
    return { points: [], trimmed: true, hiddenBecauseShort: true };
  }
  let totalM = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].segment === points[i - 1].segment) {
      totalM += haversineM(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
    }
  }
  const trimmed = trimRoutePrivacy(points, trimM);
  if (trimmed.length < 2 || totalM <= 0) {
    return { points: [], trimmed: true, hiddenBecauseShort: true };
  }

  let keptM = 0;
  const segLengths = new Map<number, number>();
  for (let i = 1; i < trimmed.length; i++) {
    if (trimmed[i].segment === trimmed[i - 1].segment) {
      const d = haversineM(trimmed[i - 1].lat, trimmed[i - 1].lng, trimmed[i].lat, trimmed[i].lng);
      keptM += d;
      segLengths.set(trimmed[i].segment, (segLengths.get(trimmed[i].segment) ?? 0) + d);
    }
  }
  const maxSegM = Math.max(0, ...segLengths.values());
  if (keptM < totalM * 0.5 || maxSegM < 120) {
    return { points: [], trimmed: true, hiddenBecauseShort: true };
  }
  return { points: trimmed, trimmed: true, hiddenBecauseShort: false };
}

export interface BestEfforts {
  longestWalkM: number | null;
  fastestKmSec: number | null;
  mostStepsDay: number | null;
}

/** Computes all-time best efforts from the walk index and daily step history (never decodes full routes). */
export function bestEfforts(
  walks: readonly WalkRecord[],
  dailySteps: Readonly<Record<string, number>>,
): BestEfforts {
  let longestWalkM: number | null = null;
  let fastestKmSec: number | null = null;

  for (const walk of realWalks(walks)) {
    if (walk.distanceM > 0 && (longestWalkM === null || walk.distanceM > longestWalkM)) {
      longestWalkM = walk.distanceM;
    }
    if (walk.distanceM >= 1000) {
      const candidate =
        walk.fastestKmSec != null && walk.fastestKmSec > 0
          ? walk.fastestKmSec
          : walk.avgPaceSecPerKm !== null && walk.avgPaceSecPerKm > 0
            ? walk.avgPaceSecPerKm
            : null;
      if (candidate !== null && (fastestKmSec === null || candidate < fastestKmSec)) {
        fastestKmSec = candidate;
      }
    }
  }

  let mostStepsDay: number | null = null;
  for (const steps of Object.values(dailySteps)) {
    if (steps > 0 && (mostStepsDay === null || steps > mostStepsDay)) {
      mostStepsDay = steps;
    }
  }

  return { longestWalkM, fastestKmSec, mostStepsDay };
}

/**
 * Consecutive days meeting `targetSteps` ending today, or ending yesterday if
 * today has not hit the target yet.
 */
export function walkStreak(
  dailySteps: Readonly<Record<string, number>>,
  targetSteps: number,
  todayKey: string,
): number {
  if (!(targetSteps > 0)) return 0;
  let cursor = (dailySteps[todayKey] ?? 0) >= targetSteps ? todayKey : addDays(todayKey, -1);
  let streak = 0;
  while ((dailySteps[cursor] ?? 0) >= targetSteps) {
    streak++;
    cursor = addDays(cursor, -1);
    if (streak > 3650) break;
  }
  return streak;
}

// ---- Formatting helpers (km, 12-hour AM/PM, plain text, no emoji) ----

export function formatDistanceKm(metres: number): string {
  const km = Math.max(0, metres) / 1000;
  return km >= 100 ? `${km.toFixed(0)} km` : `${km.toFixed(2)} km`;
}

export function formatWalkClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatWalkDurationShort(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function formatPace(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) {
    return '— /km';
  }
  const rounded = Math.round(secPerKm);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, '0')} /km`;
}

/** A ride reads in km/h: minutes per km say nothing on wheels. */
export function formatSpeed(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) return '— km/h';
  return `${(3600 / secPerKm).toFixed(1)} km/h`;
}

export function formatTime12h(epochMs: number): string {
  const d = new Date(epochMs);
  const h24 = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${period}`;
}

export function defaultWalkTitle(startedAt: number, kind: 'walk' | 'ride' = 'walk'): string {
  const h = new Date(startedAt).getHours();
  const time = h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
  return `${time} ${kind}`;
}

/** Metres of one adult walking step, for a walk the phone could not count. */
const ESTIMATED_STEP_M = 0.74;

/**
 * Steps of a walk. Without a step counter, or without permission for it, they come from the
 * distance and carry a "~" like the calories, never a 0 after kilometres. When the counter ran
 * (`counted`), its 0 is the answer.
 */
export function formatWalkSteps(steps: number, distanceM: number, counted?: boolean): string {
  if (steps > 0 || distanceM < 100 || counted === true) return Math.max(0, Math.round(steps)).toLocaleString('en-US');
  return `~${(Math.round(distanceM / ESTIMATED_STEP_M / 10) * 10).toLocaleString('en-US')}`;
}

export function formatCaloriesEstimate(kcal: number | null): string {
  if (kcal === null) return '—';
  return `~${Math.round(kcal)} kcal`;
}

/**
 * When a walk ended whose recording had already stopped, because the phone closed the app. It may be
 * found and finished a day later, so the last sign of walking counts and not the clock.
 */
export function walkEnd(walk: { startedAt: number; movingMs: number; points: readonly { timeMs: number }[] }, now: number): number {
  const lastPoint = walk.points.reduce((last, pt) => Math.max(last, pt.timeMs), 0);
  return Math.min(now, Math.max(lastPoint, walk.startedAt + walk.movingMs));
}
