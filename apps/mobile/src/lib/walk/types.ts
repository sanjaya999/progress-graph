/**
 * Plain, versioned types for walking tracking and backup.
 * Free of React and native modules so both the app and a server API can share
 * the exact same contract.
 */

export const WALK_FORMAT_VERSION = 1 as const;

/** A raw GPS sample as delivered by Android location providers. */
export interface RawTrackPoint {
  lat: number;
  lng: number;
  /** Epoch milliseconds. */
  timeMs: number;
  /** Elevation in metres above sea level, when available. */
  altitudeM?: number | null;
  /** Horizontal accuracy radius in metres (68% confidence). */
  accuracyM?: number | null;
  /** Instantaneous speed in m/s reported by the provider, when available. */
  speedMps?: number | null;
  /** True if recorded while paused (never contributes distance or moving time). */
  paused?: boolean;
}

/**
 * A cleaned route point. `segment` increments at every pause by hand, so distance, pace and splits
 * never bridge one. Walks saved before runtime 1.1.33 also have breaks at auto-pauses and lost GPS.
 */
export interface CleanPoint {
  lat: number;
  lng: number;
  /** Epoch milliseconds (quantized to 100 ms in the compact encoding). */
  timeMs: number;
  /** Elevation in metres (quantized to 0.1 m in the compact encoding), or null. */
  altitudeM: number | null;
  /** Zero-based continuous moving segment index; increments after each pause. */
  segment: number;
}

export interface KmSplit {
  /** 1-based kilometre number. */
  index: number;
  /** Metres covered in this split (1000 for full km, less for the final partial km). */
  distanceM: number;
  /** Moving time for this split in milliseconds. */
  durationMs: number;
  /** Seconds per kilometre for this split. */
  paceSecPerKm: number;
  /** Net elevation change in metres across this split (positive = climb). */
  elevationDeltaM: number;
}

export interface WalkSummary {
  distanceM: number;
  movingMs: number;
  elapsedMs: number;
  /** Average moving pace in seconds per km, or null when distance is negligible. */
  avgPaceSecPerKm: number | null;
  elevationGainM: number;
  elevationLossM: number;
  steps: number;
  /** Net (active) estimated calories in kcal, or null when body weight is unknown. */
  caloriesKcal: number | null;
  splits: KmSplit[];
}

export type WalkSource = 'app' | 'health_connect';

/**
 * On-device walk record (both our own recorded walks and external walks read
 * from Health Connect). Only `source === 'app'` walks are queued for backup.
 */
export interface WalkRecord {
  version: typeof WALK_FORMAT_VERSION;
  /** Stable UUID for app-recorded walks, or deterministic ID for external walks. */
  id: string;
  title: string;
  /** Epoch ms when the walk started. */
  startedAt: number;
  /** Epoch ms when the walk ended. */
  endedAt: number;
  /** Local YYYY-MM-DD of `startedAt`. */
  dateKey: string;
  source: WalkSource;
  /** Package or display name of the source app for Health Connect walks. */
  sourceApp: string | null;
  /** Health Connect record ID for deduplication. */
  externalId: string | null;
  distanceM: number;
  movingMs: number;
  elapsedMs: number;
  avgPaceSecPerKm: number | null;
  elevationGainM: number;
  elevationLossM: number;
  steps: number;
  /** Whether the phone's step counter ran during the walk. Missing when that is not known. */
  stepsCounted?: boolean;
  /** Its owner said that what looked like a ride was a walk. */
  confirmedWalk?: boolean;
  caloriesKcal: number | null;
  /** Body weight in kg used for the calorie estimate, or null if unknown. */
  weightKg: number | null;
  /** Compact delta-encoded full route string (see codec.ts), or null when stored in a route file or absent. */
  routeEncoded: string | null;
  /** True when a full route exists (either inline in `routeEncoded` or in the per-walk route file). */
  hasRoute?: boolean;
  /** Compact encoded preview route (at most 60 points) kept in the index for fast list rendering. */
  previewRoute?: string | null;
  /** Fastest full-km split pace in seconds/km, stored in the index so best efforts never decode full routes. */
  fastestKmSec?: number | null;
  /** Epoch ms of creation, rename, or deletion. */
  updatedAt: number;
  /** Tombstone epoch ms; survives locally until synced to the server. */
  deletedAt: number | null;
  /** True once exported to Health Connect. */
  savedToHealthConnect?: boolean;
  /** `updatedAt` of the version the account backup has. Stays on this phone. */
  backedUpAt?: number;
}

/**
 * Plain, versioned, JSON-serialisable form of a finished walk for account backup.
 * Excludes Health Connect metadata (external walks are never uploaded).
 */
export interface SerializedWalkV1 {
  version: typeof WALK_FORMAT_VERSION;
  id: string;
  title: string;
  startedAt: number;
  endedAt: number;
  dateKey: string;
  distanceM: number;
  movingMs: number;
  elapsedMs: number;
  avgPaceSecPerKm: number | null;
  elevationGainM: number;
  elevationLossM: number;
  steps: number;
  /** Whether the phone's step counter ran during the walk. Missing when that is not known. */
  stepsCounted?: boolean;
  /** Its owner said that what looked like a ride was a walk. */
  confirmedWalk?: boolean;
  caloriesKcal: number | null;
  weightKg: number | null;
  /** Compact delta-encoded route (codec.ts), or null when no GPS points exist. */
  route: string | null;
  updatedAt: number;
  deletedAt: number | null;
}

export interface DailyStepRecord {
  dateKey: string;
  steps: number;
  distanceM: number;
  source: 'health_connect' | 'sensor' | 'walks';
}

export interface ExternalWalk {
  externalId: string;
  title: string;
  sourceApp: string;
  startedAt: number;
  endedAt: number;
  dateKey: string;
  distanceM: number;
  steps: number;
  route: CleanPoint[];
}

export interface WalkDayFacts {
  steps: number | null;
  walkKm: number | null;
  walkMin: number | null;
}
