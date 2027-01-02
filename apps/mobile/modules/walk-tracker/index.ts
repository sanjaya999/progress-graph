/**
 * Android native bridge for GPS walk recording (foreground service of type
 * location, FusedLocationProviderClient with LocationManager fallback, crash
 * recovery, live notification), hardware step counter, Health Connect 30-day
 * history & opt-in export, and PNG share-card rendering.
 *
 * Only Android has a native side. On iOS, `available` is false and every call
 * safely returns a no-op / empty result.
 */
import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

import type { RawTrackPoint } from '../../src/lib/walk/types';

export type LocationPermissionState = 'fine' | 'coarse' | 'none';
export type GpsQuality = 'good' | 'weak' | 'none';

export interface WalkPermissionsStatus {
  location: LocationPermissionState;
  activityRecognition: boolean;
  locationEnabled: boolean;
  batterySaver: boolean;
  backgroundRestricted?: boolean;
  hasStepSensor: boolean;
  healthConnectStatus: 'available' | 'update_required' | 'unavailable';
  healthConnectReadGranted: boolean;
  healthConnectWriteGranted: boolean;
}

export interface ActiveWalkMetaSnapshot {
  id: string;
  accountId: string;
  startedAt: number;
  status: 'recording' | 'paused' | 'auto_paused' | 'permission_lost';
  autoPauseEnabled: boolean;
  steps: number;
  distanceM: number;
  movingMs: number;
  elapsedMs: number;
  lastAccuracyM: number | null;
  gpsQuality: GpsQuality;
  locationEnabled: boolean;
  batterySaver: boolean;
  backgroundRestricted?: boolean;
  usingGpsFallback?: boolean;
  storageFull?: boolean;
  interruptedByReboot?: boolean;
  approximateOnly: boolean;
}

export interface ActiveWalkSnapshot extends ActiveWalkMetaSnapshot {
  points: RawTrackPoint[];
  /** The recorder runs right now. Otherwise this is what a stopped one left behind. */
  live?: boolean;
  /** What ended the app during this walk. Absent while it records, and in older APKs. */
  closedBy?: 'phone' | 'person' | 'update' | 'crash' | null;
}

export interface ActiveWalkDelta extends ActiveWalkMetaSnapshot {
  pointsFromIndex: number;
  newPoints: RawTrackPoint[];
  totalPoints: number;
}

export interface NativeHealthConnectDay {
  dateKey: string;
  steps: number;
  distanceM: number;
}

export interface NativeHealthConnectWalk {
  externalId: string;
  title: string;
  sourceApp: string;
  startedAt: number;
  endedAt: number;
  dateKey: string;
  distanceM: number;
  steps: number;
  route: Array<{ lat: number; lng: number; timeMs: number; altitudeM: number | null }>;
}

export interface ShareCardOptions {
  title: string;
  dateLabel: string;
  distanceLabel: string;
  timeLabel: string;
  paceLabel: string;
  stepsLabel: string;
  caloriesLabel: string;
  dark: boolean;
  accentColor: string;
  points: Array<{ lat: number; lng: number; segment: number }>;
  /** Optional path to a MapLibre snapshot PNG to draw beneath the route. */
  mapSnapshotPath?: string | null;
  attribution?: string;
  /** Whether to draw start/end dots on the route (false when privacy-trimmed). */
  showEndpoints?: boolean;
}

export interface GpsPreviewFix {
  lat: number;
  lng: number;
  accuracyM: number | null;
  timestampMs: number;
}

declare class WalkTrackerNative extends NativeModule<{
  onWalkUpdate: (event: { delta: ActiveWalkDelta | null }) => void;
  onWalkAction: (event: { action: 'finish' | 'pause' | 'resume' }) => void;
  onGpsPreview: (event: GpsPreviewFix) => void;
}> {
  getPermissionsStatus(): Promise<WalkPermissionsStatus>;
  openLocationSettings(): void;
  openAppSettings(): void;
  openHealthConnectSettings(): void;
  requestHealthConnectPermissions(includeWrite: boolean): Promise<{ readGranted: boolean; writeGranted: boolean }>;

  startRecording(options: { id: string; accountId: string; autoPauseEnabled: boolean; notificationUrl: string }): Promise<boolean>;
  pauseRecording(): void;
  resumeRecording(): void;
  setAutoPause(enabled: boolean): void;
  setForeground(active: boolean): void;
  stopRecording(clearPersisted: boolean): ActiveWalkSnapshot | null;
  getActiveWalk(accountId: string): ActiveWalkSnapshot | null;
  getActiveWalkDelta(accountId: string, fromIndex: number): ActiveWalkDelta | null;
  discardActiveWalk(accountId: string): void;

  /** Starts listening to hardware step sensor for all-day count when Health Connect is off. */
  syncSensorSteps(accountId: string): Promise<Record<string, number>>;
  getSensorDailySteps(accountId: string): Record<string, number>;

  readHealthConnectDays(days: number): Promise<NativeHealthConnectDay[]>;
  readHealthConnectWalks(days: number): Promise<NativeHealthConnectWalk[]>;
  writeWalkToHealthConnect(walk: {
    id: string;
    title: string;
    startedAt: number;
    endedAt: number;
    distanceM: number;
    steps: number;
    route: Array<{ lat: number; lng: number; timeMs: number; altitudeM: number | null }>;
  }): Promise<boolean>;

  renderShareCard(options: ShareCardOptions): Promise<string>;
  startGpsPreview?: () => void;
  stopGpsPreview?: () => void;
}

const native = requireOptionalNativeModule<WalkTrackerNative>('WalkTracker');

const DEFAULT_STATUS: WalkPermissionsStatus = {
  location: 'none',
  activityRecognition: false,
  locationEnabled: false,
  batterySaver: false,
  hasStepSensor: false,
  healthConnectStatus: 'unavailable',
  healthConnectReadGranted: false,
  healthConnectWriteGranted: false,
};

/** The recorder takes a moment to stop, and still names a discarded walk until then. */
let discardedId: string | null = null;

/** When to look whether a discarded walk came back. The first is after the recorder has stopped on most phones. */
const GONE_CHECKS_MS = [1_500, 5_000, 15_000];

/**
 * A busy phone stops the recorder only after its files were cleared, and stopping writes them once
 * more. After the next start that walk, long saved, would look like one the phone had cut off.
 */
function keepDiscarded(accountId: string, id: string): void {
  for (const wait of GONE_CHECKS_MS) {
    setTimeout(() => {
      if (native?.getActiveWalk(accountId)?.id === id) native.discardActiveWalk(accountId);
    }, wait);
  }
}

/**
 * Installed apps without `startGpsPreview` look for GPS with the recorder itself, under this id.
 * No screen ever sees that recording, and Start replaces it with a new walk at 0.
 */
const PREVIEW_ID = 'gps-preview';
const PREVIEW_POLL_MS = 1_000;
const PREVIEW_OPEN_SLACK_MS = 5_000;
const PREVIEW_MAX_ACCURACY_M = 35;
/** A start sent while the recorder is still stopping would be lost, and Android would end the app. */
const RECORDER_STOP_MS = 1_200;

let previewAccount: string | null = null;
let previewPoll: ReturnType<typeof setInterval> | null = null;
let previewWait: ReturnType<typeof setTimeout> | null = null;
let previewSeen = false;
let recorderStoppedAt = 0;
const previewListeners = new Set<(fix: GpsPreviewFix) => void>();

const recorderStopWait = (): number => Math.max(0, recorderStoppedAt + RECORDER_STOP_MS - Date.now());

function stopRecorderPreview(discard: boolean): void {
  if (previewPoll) clearInterval(previewPoll);
  if (previewWait) clearTimeout(previewWait);
  previewPoll = null;
  previewWait = null;
  const account = previewAccount;
  previewAccount = null;
  if (!discard || !account) return;
  if (native?.getActiveWalk(account)?.id === PREVIEW_ID) {
    recorderStoppedAt = Date.now();
    native.discardActiveWalk(account);
  } else {
    // Closed before the recorder was up: it is up a moment later.
    stopLeftoverPreview(account);
  }
}

function startRecorderPreview(accountId: string): void {
  if (!native || previewAccount || previewWait) return;
  previewWait = setTimeout(() => {
    previewWait = null;
    // Starting under another id clears what is stored, so a real walk always comes first.
    const stored = native.getActiveWalk(accountId);
    if (stored && stored.id !== PREVIEW_ID) return;
    previewSeen = true;
    previewAccount = accountId;
    const openedAt = Date.now();
    void native
      .startRecording({ id: PREVIEW_ID, accountId, autoPauseEnabled: false, notificationUrl: '' })
      .then((started) => {
        if (!started && previewAccount === accountId) stopRecorderPreview(false);
      })
      .catch(() => stopRecorderPreview(false));
    previewPoll = setInterval(() => {
      const walk = native.getActiveWalk(accountId);
      if (!walk || walk.id !== PREVIEW_ID || !walk.locationEnabled) return;
      const last = walk.points[walk.points.length - 1];
      if (!last || last.timeMs < openedAt - PREVIEW_OPEN_SLACK_MS) return;
      const accuracyM = walk.lastAccuracyM ?? last.accuracyM ?? 0;
      if (accuracyM > PREVIEW_MAX_ACCURACY_M) return;
      // The recorder names no new point for someone standing still, so the last one stays good.
      const fix = { lat: last.lat, lng: last.lng, accuracyM, timestampMs: Date.now() };
      previewListeners.forEach((listener) => listener(fix));
    }, PREVIEW_POLL_MS);
  }, recorderStopWait());
}

async function startWalk(
  tracker: WalkTrackerNative,
  options: { id: string; accountId: string; autoPauseEnabled: boolean; notificationUrl: string },
): Promise<boolean> {
  const fromPreview = previewAccount !== null;
  // Not stopped first: the new id empties the recorder while GPS stays warm.
  stopRecorderPreview(false);
  const wait = recorderStopWait();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const started = await tracker.startRecording(options);
  if (started && fromPreview) {
    // GPS already runs for the preview and names no point until the phone moves; asking again gives one now.
    tracker.pauseRecording();
    tracker.resumeRecording();
  }
  return started;
}

function stopLeftoverPreview(accountId: string): void {
  setTimeout(() => {
    if (previewAccount || native?.getActiveWalk(accountId)?.id !== PREVIEW_ID) return;
    recorderStoppedAt = Date.now();
    native.discardActiveWalk(accountId);
  }, RECORDER_STOP_MS);
}

export const WalkTracker = {
  available: native !== null,
  getPermissionsStatus: (): Promise<WalkPermissionsStatus> =>
    native ? native.getPermissionsStatus() : Promise.resolve(DEFAULT_STATUS),
  openLocationSettings: (): void => { native?.openLocationSettings(); },
  openAppSettings: (): void => { native?.openAppSettings(); },
  openHealthConnectSettings: (): void => { native?.openHealthConnectSettings(); },
  requestHealthConnectPermissions: (includeWrite: boolean): Promise<{ readGranted: boolean; writeGranted: boolean }> =>
    native
      ? native.requestHealthConnectPermissions(includeWrite)
      : Promise.resolve({ readGranted: false, writeGranted: false }),
  startRecording: (options: { id: string; accountId: string; autoPauseEnabled: boolean; notificationUrl: string }): Promise<boolean> =>
    native ? startWalk(native, options) : Promise.resolve(false),
  pauseRecording: (): void => { native?.pauseRecording(); },
  resumeRecording: (): void => { native?.resumeRecording(); },
  setAutoPause: (enabled: boolean): void => { native?.setAutoPause(enabled); },
  setForeground: (active: boolean): void => { native?.setForeground(active); },
  stopRecording: (clearPersisted: boolean): ActiveWalkSnapshot | null =>
    native ? native.stopRecording(clearPersisted) : null,
  getActiveWalk: (accountId: string): ActiveWalkSnapshot | null => {
    const walk = native?.getActiveWalk(accountId) ?? null;
    if (walk?.id === PREVIEW_ID) {
      // The app was closed on the start page: end that search once.
      if (!previewSeen) {
        previewSeen = true;
        recorderStoppedAt = Date.now();
        native?.discardActiveWalk(accountId);
      }
      return null;
    }
    if (!walk || walk.id === discardedId) return null;
    // Only a running recorder answers this.
    return { ...walk, live: native?.getActiveWalkDelta(accountId, walk.points.length)?.id === walk.id };
  },
  getActiveWalkDelta: (accountId: string, fromIndex: number): ActiveWalkDelta | null => {
    const delta = native?.getActiveWalkDelta(accountId, fromIndex) ?? null;
    return delta && (delta.id === discardedId || delta.id === PREVIEW_ID) ? null : delta;
  },
  discardActiveWalk: (accountId: string): void => {
    discardedId = native?.getActiveWalk(accountId)?.id ?? discardedId;
    recorderStoppedAt = Date.now();
    native?.discardActiveWalk(accountId);
    if (discardedId) keepDiscarded(accountId, discardedId);
  },
  syncSensorSteps: (accountId: string): Promise<Record<string, number>> =>
    native ? native.syncSensorSteps(accountId) : Promise.resolve({}),
  getSensorDailySteps: (accountId: string): Record<string, number> =>
    native ? native.getSensorDailySteps(accountId) : {},
  readHealthConnectDays: (days: number): Promise<NativeHealthConnectDay[]> =>
    native ? native.readHealthConnectDays(days) : Promise.resolve([]),
  readHealthConnectWalks: (days: number): Promise<NativeHealthConnectWalk[]> =>
    native ? native.readHealthConnectWalks(days) : Promise.resolve([]),
  writeWalkToHealthConnect: (walk: {
    id: string;
    title: string;
    startedAt: number;
    endedAt: number;
    distanceM: number;
    steps: number;
    route: Array<{ lat: number; lng: number; timeMs: number; altitudeM: number | null }>;
  }): Promise<boolean> => (native ? native.writeWalkToHealthConnect(walk) : Promise.resolve(false)),
  renderShareCard: (options: ShareCardOptions): Promise<string> =>
    native ? native.renderShareCard(options) : Promise.reject(new Error('WalkTracker unavailable')),
  addUpdateListener(listener: (delta: ActiveWalkDelta | null) => void): { remove: () => void } {
    const sub = native?.addListener('onWalkUpdate', (event) => {
      if (event.delta?.id !== PREVIEW_ID) listener(event.delta);
    });
    return { remove: () => sub?.remove() };
  },
  addActionListener(listener: (action: 'finish' | 'pause' | 'resume') => void): { remove: () => void } {
    const sub = native?.addListener('onWalkAction', (event) => listener(event.action));
    return { remove: () => sub?.remove() };
  },
  /** Looks for GPS without recording a walk. */
  startGpsPreview: (accountId: string): void => {
    if (typeof native?.startGpsPreview === 'function') native.startGpsPreview();
    else startRecorderPreview(accountId);
  },
  stopGpsPreview: (): void => {
    if (typeof native?.stopGpsPreview === 'function') native.stopGpsPreview();
    else stopRecorderPreview(true);
  },
  addGpsPreviewListener(listener: (fix: GpsPreviewFix) => void): { remove: () => void } {
    if (typeof native?.startGpsPreview !== 'function') {
      previewListeners.add(listener);
      return { remove: () => previewListeners.delete(listener) };
    }
    const sub = native.addListener('onGpsPreview', (event) => listener(event));
    return { remove: () => sub.remove() };
  },
};
