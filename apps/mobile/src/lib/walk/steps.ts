/**
 * Step and walk deduplication across Health Connect, the phone's hardware step
 * counter, our own recorded walks, and walks recorded by other apps.
 *
 * Rules:
 * 1. Never count the same steps twice, and never treat missing data as 0.
 *    - No row for a day means unknown (`null`).
 *    - When both Health Connect and the phone's hardware step sensor have data
 *      for a day, take the larger (floored by our own recorded walk steps).
 *    - When only one source has data, use it (floored by our own recorded walk
 *      steps). When none have data and no walks were recorded, return `null`.
 * 2. Multi-day step sensor deltas are split across days by waking hours
 *    (7:00 AM to 11:00 PM local time), never dumped onto today.
 * 3. Never list the same walk twice.
 *    - Drop external walks from our own package name.
 *    - Drop external walks matching an existing app walk's `externalId` or
 *      overlapping >= 50% of the shorter walk's duration.
 */
import { formatDateKey } from '../../../../../packages/core/src/periods.ts';
import { estimateStepCalories, estimateWalkCalories } from './calories.ts';
import { encodeRoute } from './codec.ts';
import { buildPreviewRoute, fastestKmPace, summarizeTrack } from './math.ts';
import { realWalks } from './ride.ts';
import { WALK_FORMAT_VERSION } from './types.ts';
import type { DailyStepRecord, ExternalWalk, WalkRecord } from './types.ts';

export interface MergeDayStepsInput {
  dateKey: string;
  /** Aggregated daily steps from Health Connect, or null if unavailable/denied/no row for this day. */
  healthConnectSteps: number | null;
  healthConnectDistanceM: number | null;
  /** Daily steps from the phone's hardware step counter, or null if unavailable/denied/no reading. */
  sensorSteps: number | null;
  /** Our own recorded walks on this dateKey. Deleted ones and rides are left out. */
  appWalks: readonly WalkRecord[];
}

const STRIDE_M = 0.74;
const WAKING_START_HOUR = 7;
const WAKING_END_HOUR = 23;

/** Merges step sources for one day without double-counting; returns null when data is unknown. */
export function mergeDaySteps(input: MergeDayStepsInput): DailyStepRecord | null {
  const { dateKey, healthConnectSteps, healthConnectDistanceM, sensorSteps, appWalks } = input;
  const activeWalks = realWalks(appWalks).filter((w) => w.source === 'app');
  const walkSteps = activeWalks.reduce((sum, w) => sum + Math.max(0, w.steps), 0);
  const walkDistM = activeWalks.reduce((sum, w) => sum + Math.max(0, w.distanceM), 0);

  if (healthConnectSteps !== null && sensorSteps !== null) {
    const steps = Math.max(healthConnectSteps, sensorSteps, walkSteps);
    const sensorWins = sensorSteps > healthConnectSteps;
    const extraSteps = Math.max(0, steps - walkSteps);
    const estimatedSensorDist = walkDistM + extraSteps * STRIDE_M;
    const distanceM = sensorWins
      ? Math.max(healthConnectDistanceM ?? 0, estimatedSensorDist)
      : healthConnectDistanceM !== null
        ? Math.max(healthConnectDistanceM, walkDistM)
        : Math.max(walkDistM, steps * STRIDE_M * 0.9);
    return {
      dateKey,
      steps: Math.round(steps),
      distanceM: Math.round(distanceM),
      source: sensorWins ? 'sensor' : 'health_connect',
    };
  }

  if (healthConnectSteps !== null) {
    const steps = Math.max(healthConnectSteps, walkSteps);
    const distanceM =
      healthConnectDistanceM !== null
        ? Math.max(healthConnectDistanceM, walkDistM)
        : Math.max(walkDistM, steps * STRIDE_M * 0.9);
    return {
      dateKey,
      steps: Math.round(steps),
      distanceM: Math.round(distanceM),
      source: 'health_connect',
    };
  }

  if (sensorSteps !== null) {
    const steps = Math.max(sensorSteps, walkSteps);
    const extraSteps = Math.max(0, steps - walkSteps);
    return {
      dateKey,
      steps: Math.round(steps),
      distanceM: Math.round(walkDistM + extraSteps * STRIDE_M),
      source: 'sensor',
    };
  }

  if (activeWalks.length > 0) {
    return {
      dateKey,
      steps: Math.round(walkSteps),
      distanceM: Math.round(walkDistM),
      source: 'walks',
    };
  }

  return null;
}

/**
 * Splits a hardware step counter delta over the local calendar days between
 * `prevTimeMs` and `nowTimeMs`, weighted by waking hours (7:00 AM to 11:00 PM).
 * If the entire interval falls inside sleeping hours (11:00 PM to 7:00 AM),
 * falls back to raw overlap with each calendar day.
 * Returns an empty record when `deltaSteps <= 0` or `prevTimeMs` is null
 * (first-ever reading: no first-day guess).
 */
export function splitStepsByWakingHours(params: {
  deltaSteps: number;
  prevTimeMs: number | null;
  nowTimeMs: number;
}): Record<string, number> {
  const delta = Math.round(params.deltaSteps);
  if (delta <= 0 || params.prevTimeMs === null) return {};

  const { prevTimeMs, nowTimeMs } = params;
  if (nowTimeMs <= prevTimeMs) {
    return { [formatDateKey(new Date(nowTimeMs))]: delta };
  }

  const startDate = new Date(prevTimeMs);
  const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const endDate = new Date(nowTimeMs);
  const endDayStart = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime();

  const buckets: Array<{ dateKey: string; wakingMs: number; rawMs: number }> = [];
  while (cursor.getTime() <= endDayStart) {
    const dayStart = cursor.getTime();
    const nextDay = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    const dayEnd = nextDay.getTime();
    const wakeStart = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), WAKING_START_HOUR, 0, 0, 0).getTime();
    const wakeEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), WAKING_END_HOUR, 0, 0, 0).getTime();

    const rawMs = Math.max(0, Math.min(nowTimeMs, dayEnd) - Math.max(prevTimeMs, dayStart));
    const wakingMs = Math.max(0, Math.min(nowTimeMs, wakeEnd) - Math.max(prevTimeMs, wakeStart));
    if (rawMs > 0) {
      buckets.push({ dateKey: formatDateKey(cursor), wakingMs, rawMs });
    }
    cursor.setFullYear(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate());
    if (buckets.length > 60) break;
  }

  if (buckets.length === 0) {
    return { [formatDateKey(new Date(nowTimeMs))]: delta };
  }

  const totalWaking = buckets.reduce((sum, b) => sum + b.wakingMs, 0);
  const useWaking = totalWaking > 0;
  const totalWeight = useWaking ? totalWaking : buckets.reduce((sum, b) => sum + b.rawMs, 0);

  if (totalWeight <= 0) {
    return { [formatDateKey(new Date(nowTimeMs))]: delta };
  }

  // Largest-remainder distribution so integer shares sum to exactly `delta`.
  const shares = buckets.map((b) => {
    const exact = (delta * (useWaking ? b.wakingMs : b.rawMs)) / totalWeight;
    const floor = Math.floor(exact);
    return { dateKey: b.dateKey, floor, rem: exact - floor };
  });

  const remainder = delta - shares.reduce((sum, s) => sum + s.floor, 0);
  const byRemainder = [...shares].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remainder && i < byRemainder.length; i++) {
    byRemainder[i].floor += 1;
  }

  const out: Record<string, number> = {};
  for (const s of shares) {
    if (s.floor > 0) out[s.dateKey] = s.floor;
  }
  return out;
}

/** Fraction of the shorter interval covered by the overlap of [aStart, aEnd] and [bStart, bEnd]. */
function overlapFraction(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const overlap = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  if (overlap <= 0) return 0;
  const shorter = Math.min(Math.max(1, aEnd - aStart), Math.max(1, bEnd - bStart));
  return overlap / shorter;
}

/**
 * Merges our own walks with external walks from Health Connect, dropping
 * duplicates and our own package's exported sessions.
 */
export function mergeWalkFeed(params: {
  ownWalks: readonly WalkRecord[];
  externalWalks: readonly ExternalWalk[];
  ownPackageName?: string | null;
  weightKg: number | null;
}): WalkRecord[] {
  const { ownWalks, externalWalks, ownPackageName, weightKg } = params;
  const activeOwn = ownWalks.filter((w) => w.deletedAt === null);
  const seenExternalIds = new Set<string>();
  for (const w of activeOwn) {
    if (w.externalId) seenExternalIds.add(w.externalId);
  }

  const merged: WalkRecord[] = [...activeOwn];

  for (const ext of externalWalks) {
    if (ownPackageName && ext.sourceApp === ownPackageName) continue;
    if (seenExternalIds.has(ext.externalId)) continue;
    const duplicatesOwn = activeOwn.some((own) => overlapFraction(own.startedAt, own.endedAt, ext.startedAt, ext.endedAt) >= 0.5);
    if (duplicatesOwn) continue;
    seenExternalIds.add(ext.externalId);

    const hasRoute = ext.route.length >= 2;
    const summary = hasRoute
      ? summarizeTrack(ext.route, {
          steps: ext.steps,
          weightKg,
          startedAt: ext.startedAt,
          endedAt: ext.endedAt,
        })
      : null;

    const distanceM = summary && summary.distanceM > 0 ? summary.distanceM : ext.distanceM;
    const elapsedMs = Math.max(0, ext.endedAt - ext.startedAt);
    const movingMs = summary && summary.movingMs > 0 ? summary.movingMs : elapsedMs;
    const avgPaceSecPerKm = distanceM >= 20 && movingMs > 0 ? (movingMs / 1000) / (distanceM / 1000) : null;

    // External walks without a GPS route still get a calorie estimate from their distance
    // (or steps if distance is missing) so their steps aren't subtracted without calories.
    const caloriesKcal =
      summary !== null
        ? summary.caloriesKcal
        : distanceM > 0
          ? estimateWalkCalories({
              distanceM,
              movingMs: movingMs > 0 ? movingMs : Math.round((distanceM / 1.35) * 1000),
              elevationGainM: 0,
              weightKg,
            })
          : ext.steps > 0
            ? estimateStepCalories(ext.steps, weightKg)
            : weightKg !== null && weightKg > 0
              ? 0
              : null;

    merged.push({
      version: WALK_FORMAT_VERSION,
      id: `hc:${ext.externalId}`,
      title: ext.title || 'Walk',
      startedAt: ext.startedAt,
      endedAt: ext.endedAt,
      dateKey: ext.dateKey,
      source: 'health_connect',
      sourceApp: ext.sourceApp,
      externalId: ext.externalId,
      distanceM: Math.round(distanceM * 10) / 10,
      movingMs: Math.round(movingMs),
      elapsedMs: Math.round(elapsedMs),
      avgPaceSecPerKm: avgPaceSecPerKm !== null ? Math.round(avgPaceSecPerKm * 10) / 10 : null,
      elevationGainM: summary?.elevationGainM ?? 0,
      elevationLossM: summary?.elevationLossM ?? 0,
      steps: Math.max(0, Math.round(ext.steps)),
      caloriesKcal,
      weightKg,
      routeEncoded: hasRoute ? encodeRoute(ext.route) : null,
      hasRoute,
      previewRoute: hasRoute ? buildPreviewRoute(ext.route) : null,
      fastestKmSec: fastestKmPace(summary?.splits ?? [], distanceM, avgPaceSecPerKm),
      updatedAt: ext.endedAt,
      deletedAt: null,
    });
  }

  merged.sort((a, b) => b.startedAt - a.startedAt);
  return merged;
}

/**
 * Counts steps taken outside recorded walks for a day so step calories and
 * walk calories are never double-counted. The few steps of a ride were real, so they stay.
 */
export function nonWalkSteps(dayTotalSteps: number, dayWalks: readonly WalkRecord[]): number {
  const walkSteps = realWalks(dayWalks)
    .reduce((sum, w) => sum + Math.max(0, w.steps), 0);
  return Math.max(0, Math.round(dayTotalSteps - walkSteps));
}
