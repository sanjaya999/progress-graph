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
    native ? native.startRecording(options) : Promise.resolve(false),
  pauseRecording: (): void => { native?.pauseRecording(); },
  resumeRecording: (): void => { native?.resumeRecording(); },
  setAutoPause: (enabled: boolean): void => { native?.setAutoPause(enabled); },
  setForeground: (active: boolean): void => { native?.setForeground(active); },
  stopRecording: (clearPersisted: boolean): ActiveWalkSnapshot | null =>
    native ? native.stopRecording(clearPersisted) : null,
  getActiveWalk: (accountId: string): ActiveWalkSnapshot | null => {
    const walk = native?.getActiveWalk(accountId) ?? null;
    return walk && walk.id === discardedId ? null : walk;
  },
  getActiveWalkDelta: (accountId: string, fromIndex: number): ActiveWalkDelta | null => {
    const delta = native?.getActiveWalkDelta(accountId, fromIndex) ?? null;
    return delta && delta.id === discardedId ? null : delta;
  },
  discardActiveWalk: (accountId: string): void => {
    discardedId = native?.getActiveWalk(accountId)?.id ?? discardedId;
    native?.discardActiveWalk(accountId);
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
    const sub = native?.addListener('onWalkUpdate', (event) => listener(event.delta));
    return { remove: () => sub?.remove() };
  },
  addActionListener(listener: (action: 'finish' | 'pause' | 'resume') => void): { remove: () => void } {
    const sub = native?.addListener('onWalkAction', (event) => listener(event.action));
    return { remove: () => sub?.remove() };
  },
  hasNativeGpsPreview: typeof native?.startGpsPreview === 'function',
  startGpsPreview: (): void => {
    if (typeof native?.startGpsPreview === 'function') native.startGpsPreview();
  },
  stopGpsPreview: (): void => {
    if (typeof native?.stopGpsPreview === 'function') native.stopGpsPreview();
  },
  addGpsPreviewListener(listener: (fix: GpsPreviewFix) => void): { remove: () => void } {
    const sub = native?.addListener('onGpsPreview', (event) => listener(event));
    return { remove: () => sub?.remove() };
  },
};
