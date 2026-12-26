/**
 * Step and walk deduplication across Health Connect, the phone's hardware step
 * counter, our own recorded walks, and walks recorded by other apps.
 *
 * Rules:
 * 1. Never count the same steps twice.
 *    - When Health Connect has data for a day, its aggregated total is the base
 *      (Health Connect already deduplicates across apps and sensors). If our
 *      app recorded walks that day which were NOT written to Health Connect, we
 *      take `max(hcSteps, appWalkSteps)` rather than adding them, because the
 *      phone sensor / Health Connect usually already counted the same steps.
 *    - When Health Connect is unavailable or not connected, we use the phone's
 *      hardware step sensor total for the day, floored by our own recorded walk
 *      steps (`max(sensorSteps, appWalkSteps)`).
 * 2. Never list the same walk twice.
 *    - Drop external walks from our own package name.
 *    - Drop external walks matching an existing app walk's `externalId` or
 *      overlapping >= 50% of the shorter walk's duration.
 */
import { encodeRoute } from './codec.ts';
import { summarizeTrack } from './math.ts';
import { WALK_FORMAT_VERSION } from './types.ts';
import type { DailyStepRecord, ExternalWalk, WalkRecord } from './types.ts';

export interface MergeDayStepsInput {
  dateKey: string;
  /** Aggregated daily steps from Health Connect, or null if unavailable/denied. */
  healthConnectSteps: number | null;
  healthConnectDistanceM: number | null;
  /** Daily steps from the phone's hardware step counter, or null if unavailable/denied. */
  sensorSteps: number | null;
  /** Our own active (non-deleted) recorded walks on this dateKey. */
  appWalks: readonly WalkRecord[];
}

const STRIDE_M = 0.74;

/** Merges step sources for one day without double-counting. */
export function mergeDaySteps(input: MergeDayStepsInput): DailyStepRecord | null {
  const { dateKey, healthConnectSteps, healthConnectDistanceM, sensorSteps, appWalks } = input;
  const activeWalks = appWalks.filter((w) => w.deletedAt === null && w.source === 'app');
  const walkSteps = activeWalks.reduce((sum, w) => sum + Math.max(0, w.steps), 0);
  const walkDistM = activeWalks.reduce((sum, w) => sum + Math.max(0, w.distanceM), 0);

  if (healthConnectSteps !== null) {
    const steps = Math.max(healthConnectSteps, walkSteps);
    const distanceM = Math.max(healthConnectDistanceM ?? 0, walkDistM, steps * STRIDE_M * 0.9);
    return {
      dateKey,
      steps: Math.round(steps),
      distanceM: Math.round(healthConnectDistanceM !== null ? Math.max(healthConnectDistanceM, walkDistM) : distanceM),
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
      caloriesKcal: summary?.caloriesKcal ?? null,
      weightKg,
      routeEncoded: hasRoute ? encodeRoute(ext.route) : null,
      updatedAt: ext.endedAt,
      deletedAt: null,
    });
  }

  merged.sort((a, b) => b.startedAt - a.startedAt);
  return merged;
}

/**
 * Counts steps taken outside recorded walks for a day so step calories and
 * walk calories are never double-counted.
 */
export function nonWalkSteps(dayTotalSteps: number, dayWalks: readonly WalkRecord[]): number {
  const walkSteps = dayWalks
    .filter((w) => w.deletedAt === null)
    .reduce((sum, w) => sum + Math.max(0, w.steps), 0);
  return Math.max(0, Math.round(dayTotalSteps - walkSteps));
}
