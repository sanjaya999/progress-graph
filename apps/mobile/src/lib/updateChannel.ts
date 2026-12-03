/** Decides whether a server release is a safe update for this build. Pure, so Node tests can run it. */

export type AppChannel = 'production' | 'staging';

export const STAGING_TAG_PREFIX = 'android-staging-';

export const PACKAGE_NAMES: Record<AppChannel, string> = {
  production: 'com.sanjaya.progressgraph',
  staging: 'com.sanjaya.progressgraph.staging',
};

/** Body of `GET /api/app/latest`. Servers older than channel support omit `channel` and `packageName`. */
export interface LatestRelease {
  available: boolean;
  version: string | null;
  tagName: string | null;
  name?: string;
  releaseNotes?: string;
  apkUrl: string | null;
  apkSizeBytes?: number | null;
  publishedAt?: string | null;
  releaseUrl?: string;
  channel?: string;
  packageName?: string;
}

function parseVersion(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return match ? match.slice(1).map(Number) : null;
}

/** Numeric `a.b.c` comparison that ignores suffixes like `-staging`; anything unparsable is never "newer". */
export function isNewerVersion(latest: string, current: string): boolean {
  const next = parseVersion(latest);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let i = 0; i < 3; i++) {
    if (next[i] !== now[i]) return next[i] > now[i];
  }
  return false;
}

function apkFileName(apkUrl: string): string {
  const path = apkUrl.split(/[?#]/, 1)[0];
  return path.slice(path.lastIndexOf('/') + 1).toLowerCase();
}

/** Whether this download URL is an APK built for `channel`, judged by the release workflow's file names. */
export function isChannelApkUrl(apkUrl: string, channel: AppChannel): boolean {
  return apkFileName(apkUrl).includes('staging') === (channel === 'staging');
}

/**
 * Every signal the server sends must agree with this build's channel. Staging also requires the explicit
 * `channel: 'staging'`, so a server that ignores `?channel=` and answers with production is rejected.
 */
export function isReleaseForChannel(latest: LatestRelease, channel: AppChannel): boolean {
  if (channel === 'staging' ? latest.channel !== 'staging' : latest.channel !== undefined && latest.channel !== channel) {
    return false;
  }
  if (latest.packageName !== undefined && latest.packageName !== PACKAGE_NAMES[channel]) return false;
  if (!latest.tagName || latest.tagName.startsWith(STAGING_TAG_PREFIX) !== (channel === 'staging')) return false;
  return Boolean(latest.apkUrl && isChannelApkUrl(latest.apkUrl, channel));
}

export function hasUpdateFor(latest: LatestRelease, channel: AppChannel, currentVersion: string): boolean {
  return Boolean(
    latest.available &&
      latest.version &&
      isReleaseForChannel(latest, channel) &&
      isNewerVersion(latest.version, currentVersion),
  );
}
