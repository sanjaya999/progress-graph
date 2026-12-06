/**
 * Pure progress math for in-app updates. expo-updates reports that an OTA download is running but
 * not how far along it is, so the bar shows a bounded estimate until the update is actually ready.
 */

export type OtaPhase = 'idle' | 'checking' | 'downloading' | 'ready';

/** Where the estimate starts, so a running download never reads 0%. */
export const OTA_ESTIMATE_FLOOR = 12;
/** The estimate never passes this; only a finished download shows 100%. */
export const OTA_ESTIMATE_CEILING = 88;
/** Time constant of the estimate: about 63% of the way to the ceiling after this long. */
const OTA_ESTIMATE_TAU_MS = 4000;

/** A whole percent in 0–100. Non-finite input reads as 0. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)));
}

/** Rises quickly at first and slows as it nears the ceiling, like a real download's tail. */
export function estimateOtaProgress(elapsedMs: number): number {
  const elapsed = Math.max(0, elapsedMs);
  const span = OTA_ESTIMATE_CEILING - OTA_ESTIMATE_FLOOR;
  return Math.min(
    OTA_ESTIMATE_CEILING,
    Math.floor(OTA_ESTIMATE_FLOOR + span * (1 - Math.exp(-elapsed / OTA_ESTIMATE_TAU_MS))),
  );
}

export function otaPhaseOf(flags: { isChecking: boolean; isDownloading: boolean; isUpdatePending: boolean }): OtaPhase {
  if (flags.isUpdatePending) return 'ready';
  if (flags.isDownloading) return 'downloading';
  if (flags.isChecking) return 'checking';
  return 'idle';
}

export function otaProgressFor(phase: OtaPhase, elapsedMs: number): number {
  if (phase === 'ready') return 100;
  if (phase === 'downloading') return estimateOtaProgress(elapsedMs);
  return 0;
}

/** Status line inside an APK download bar: the download, then the hand-off to Android's installer. */
export function apkProgressStatus(percent: number): string {
  return clampPercent(percent) < 100 ? 'Downloading update…' : 'Opening installer…';
}
