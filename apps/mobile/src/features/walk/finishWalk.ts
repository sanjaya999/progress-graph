/** Ends a recording: works out its figures, saves it, and only then lets go of the recorded files. */
import { formatDateKey } from '@progress-graph/core';

import { WalkTracker } from '../../../modules/walk-tracker';
import type { ActiveWalkSnapshot } from '../../../modules/walk-tracker';
import { toast } from '../../lib/haptics';
import { encodeRoute } from '../../lib/walk/codec';
import { buildPreviewRoute, cleanTrack, computeWalkMetrics, defaultWalkTitle, fastestKmPace, walkEnd } from '../../lib/walk/math';
import { getWalkStoreSnapshot, markWalkSavedToHealthConnect, saveFinishedWalk } from '../../lib/walk/store';
import { WALK_FORMAT_VERSION } from '../../lib/walk/types';
import type { WalkRecord } from '../../lib/walk/types';

/** Rejects when the walk could not be saved. The recording is then still there, with the same id. */
export async function finishWalk(accountId: string, shown: ActiveWalkSnapshot | null, weightKg: number | null): Promise<WalkRecord | null> {
  const running = WalkTracker.stopRecording(false);
  const stopped = running ?? WalkTracker.getActiveWalk(accountId) ?? shown;
  if (!stopped) return null;
  const cleaned = cleanTrack(stopped.points);
  // Use monotonic elapsedMs from the native service so wall-clock jumps never corrupt endedAt.
  const monotonicEnd = stopped.startedAt + Math.max(stopped.elapsedMs, stopped.movingMs);
  const endedAt = running ? monotonicEnd : walkEnd(stopped, monotonicEnd);
  const metrics = computeWalkMetrics({
    cleanedPoints: cleaned,
    serviceDistanceM: stopped.distanceM,
    serviceMovingMs: stopped.movingMs,
    steps: stopped.steps,
    weightKg,
    startedAt: stopped.startedAt,
    endedAt,
  });
  const walk: WalkRecord = {
    version: WALK_FORMAT_VERSION,
    id: stopped.id,
    title: defaultWalkTitle(stopped.startedAt),
    startedAt: stopped.startedAt,
    endedAt,
    dateKey: formatDateKey(new Date(stopped.startedAt)),
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: metrics.distanceM,
    movingMs: metrics.movingMs,
    elapsedMs: metrics.elapsedMs,
    avgPaceSecPerKm: metrics.avgPaceSecPerKm,
    elevationGainM: metrics.elevationGainM,
    elevationLossM: metrics.elevationLossM,
    steps: metrics.steps,
    caloriesKcal: metrics.caloriesKcal,
    weightKg,
    routeEncoded: cleaned.length >= 2 ? encodeRoute(cleaned) : null,
    hasRoute: cleaned.length >= 2,
    previewRoute: cleaned.length >= 2 ? buildPreviewRoute(cleaned) : null,
    fastestKmSec: fastestKmPace(metrics.splits, metrics.distanceM, metrics.avgPaceSecPerKm),
    updatedAt: Date.now(),
    deletedAt: null,
  };
  await saveFinishedWalk(walk);
  WalkTracker.discardActiveWalk(accountId);

  // The walk is safe by now, so a problem here must not look like a failed save.
  if (getWalkStoreSnapshot().settings.saveToHealthConnect) {
    try {
      const { healthConnectWriteGranted } = await WalkTracker.getPermissionsStatus();
      const exported = healthConnectWriteGranted && await WalkTracker.writeWalkToHealthConnect({
        id: walk.id,
        title: walk.title,
        startedAt: walk.startedAt,
        endedAt: walk.endedAt,
        distanceM: walk.distanceM,
        steps: walk.steps,
        route: cleaned.map((pt) => ({ lat: pt.lat, lng: pt.lng, timeMs: pt.timeMs, altitudeM: pt.altitudeM })),
      });
      if (exported) await markWalkSavedToHealthConnect(walk.id).catch(() => {});
    } catch {
      toast('Could not add the walk to Health Connect', { alert: true });
    }
  }
  return walk;
}
