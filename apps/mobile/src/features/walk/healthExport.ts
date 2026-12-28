/** Copies a saved walk to Health Connect when the person turned that on. */
import { WalkTracker } from '../../../modules/walk-tracker';
import { toast } from '../../lib/haptics';
import { decodeRoute } from '../../lib/walk/codec';
import { isRide } from '../../lib/walk/ride';
import { getWalkStoreSnapshot, markWalkSavedToHealthConnect, readWalkRoute } from '../../lib/walk/store';
import type { CleanPoint, WalkRecord } from '../../lib/walk/types';

/** The walk is already safe, so a problem here only shows a message. A ride is not exported as a walk. */
export async function exportToHealthConnect(walk: WalkRecord, points: readonly CleanPoint[]): Promise<void> {
  if (!getWalkStoreSnapshot().settings.saveToHealthConnect || walk.savedToHealthConnect || isRide(walk)) return;
  try {
    const { healthConnectWriteGranted } = await WalkTracker.getPermissionsStatus();
    const exported = healthConnectWriteGranted && await WalkTracker.writeWalkToHealthConnect({
      id: walk.id,
      title: walk.title,
      startedAt: walk.startedAt,
      endedAt: walk.endedAt,
      distanceM: walk.distanceM,
      steps: walk.steps,
      route: points.map((pt) => ({ lat: pt.lat, lng: pt.lng, timeMs: pt.timeMs, altitudeM: pt.altitudeM })),
    });
    if (exported) await markWalkSavedToHealthConnect(walk.id).catch(() => {});
  } catch {
    toast('Could not add the walk to Health Connect', { alert: true });
  }
}

/** For a walk that is only now known to be one. */
export async function exportSavedWalk(id: string): Promise<void> {
  const walk = getWalkStoreSnapshot().walks.find((one) => one.id === id && one.deletedAt === null);
  if (!walk) return;
  const encoded = walk.hasRoute ? await readWalkRoute(id).catch(() => null) : null;
  await exportToHealthConnect(walk, encoded ? decodeRoute(encoded) : []);
}
