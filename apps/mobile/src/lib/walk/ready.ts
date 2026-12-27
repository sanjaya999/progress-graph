/**
 * Pure start-readiness rules for the walk recording screen.
 * Nothing counts until a fresh, usable GPS fix arrives and the person presses
 * Start — or after 15 seconds without GPS, when "Start without GPS" is offered.
 */

/** Maximum GPS accuracy radius (metres) accepted before enabling Start, matching WalkRecordingService. */
export const READY_MAX_ACCURACY_M = 35;

/** Maximum age (ms) of a fix to be treated as fresh rather than a stored old position. */
export const READY_FRESH_WINDOW_MS = 15_000;

/** Allow small clock/delivery slack (ms) before screen open for an active fix just received. */
export const READY_OPEN_SLACK_MS = 5_000;

/** Wait before offering "Start without GPS" when no usable fix arrives. */
export const READY_OFFER_NO_GPS_MS = 15_000;

export interface ReadyFixCandidate {
  lat: number;
  lng: number;
  accuracyM: number | null;
  timestampMs: number | null;
}

/**
 * Returns true only when `fix` has valid coordinates, accuracy <= 35 m, and a
 * fresh timestamp (not a stale cached location from before opening the screen).
 */
export function isUsableReadyFix(
  fix: ReadyFixCandidate,
  openedAtMs: number,
  nowMs: number,
): boolean {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return false;
  if (Math.abs(fix.lat) > 90 || Math.abs(fix.lng) > 180) return false;
  if (fix.accuracyM === null || !Number.isFinite(fix.accuracyM)) return false;
  if (fix.accuracyM < 0 || fix.accuracyM > READY_MAX_ACCURACY_M) return false;
  if (fix.timestampMs === null || !Number.isFinite(fix.timestampMs)) return false;
  if (fix.timestampMs < openedAtMs - READY_OPEN_SLACK_MS) return false;
  if (nowMs - fix.timestampMs > READY_FRESH_WINDOW_MS) return false;
  return true;
}

/** Returns true once enough time has elapsed without a usable fix to offer "Start without GPS". */
export function shouldOfferStartWithoutGps(
  openedAtMs: number,
  nowMs: number,
  hasReadyFix: boolean,
): boolean {
  return !hasReadyFix && nowMs - openedAtMs >= READY_OFFER_NO_GPS_MS;
}

/** Returns true when coordinates and accuracy alone qualify as a usable GPS fix (<= 35 m). */
export function isAccurateReadyCoords(fix: Pick<ReadyFixCandidate, 'lat' | 'lng' | 'accuracyM'>): boolean {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return false;
  if (Math.abs(fix.lat) > 90 || Math.abs(fix.lng) > 180) return false;
  if (fix.accuracyM === null || !Number.isFinite(fix.accuracyM)) return false;
  return fix.accuracyM >= 0 && fix.accuracyM <= READY_MAX_ACCURACY_M;
}

/**
 * Returns true when `next` is a genuinely different fix from `prev` (coordinates
 * or timestamp changed), proving the OS delivered a new reading after the screen
 * opened even when a device or emulator emits an offset GPS clock timestamp.
 */
export function isDifferentReadyFix(
  prev: ReadyFixCandidate | null,
  next: ReadyFixCandidate,
): boolean {
  if (!prev) return true;
  return (
    Math.abs(next.lat - prev.lat) > 1e-7 ||
    Math.abs(next.lng - prev.lng) > 1e-7 ||
    next.timestampMs !== prev.timestampMs
  );
}
