/** Self-update for the sideloaded APK: check the server, download, hand over to Android. Android only. */
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Platform } from 'react-native';

/** Body of `GET /api/app/latest`. */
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
}

/** True when built from the `staging` branch (`com.sanjaya.progressgraph.staging`). */
export const isStagingBuild = Constants.expoConfig?.extra?.appVariant === 'staging';

/** iOS can't install an APK, and staging builds have a separate package ID from production releases. */
export const canSelfUpdate = Platform.OS === 'android' && !isStagingBuild;

export interface UpdateCheck {
  hasUpdate: boolean;
  currentVersion: string;
  latest: LatestRelease;
}

/** The installer closed without replacing the app: cancelled, or not allowed yet. */
export class InstallNotCompletedError extends Error {
  constructor() {
    super(
      'The update wasn’t installed. If Android blocked it, allow “Install unknown apps” for Progress Graph, then try again.',
    );
    this.name = 'InstallNotCompletedError';
  }
}

export function getCurrentAppVersion(): string {
  return Constants.expoConfig?.version ?? '1.0.0';
}

function parseVersion(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return match ? match.slice(1).map(Number) : null;
}

/** Numeric `a.b.c` comparison; anything unparsable is never "newer". */
export function isNewerVersion(latest: string, current: string): boolean {
  const next = parseVersion(latest);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let i = 0; i < 3; i++) {
    if (next[i] !== now[i]) return next[i] > now[i];
  }
  return false;
}

export async function checkForAppUpdate(apiBaseUrl: string): Promise<UpdateCheck> {
  if (!canSelfUpdate) {
    return {
      hasUpdate: false,
      currentVersion: getCurrentAppVersion(),
      latest: { available: false, version: null, tagName: null, apkUrl: null },
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let latest: LatestRelease;
  try {
    const response = await fetch(`${apiBaseUrl}/api/app/latest`, {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    latest = (await response.json()) as LatestRelease;
  } catch {
    throw new Error('Couldn’t check for updates. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  const currentVersion = getCurrentAppVersion();
  const hasUpdate = Boolean(
    latest.available && latest.apkUrl && latest.version && isNewerVersion(latest.version, currentVersion),
  );
  return { hasUpdate, currentVersion, latest };
}

/** The APK already on disk, so retrying the installer doesn't download it again. */
let downloadedUrl: string | null = null;

async function download(apkUrl: string, target: string, onProgress: (pct: number) => void): Promise<void> {
  if (downloadedUrl === apkUrl && (await FileSystem.getInfoAsync(target)).exists) {
    onProgress(100);
    return;
  }
  downloadedUrl = null;
  onProgress(0);

  let reported = 0;
  const task = FileSystem.createDownloadResumable(
    apkUrl,
    target,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      if (totalBytesExpectedToWrite <= 0) return;
      const pct = Math.min(100, Math.floor((totalBytesWritten * 100) / totalBytesExpectedToWrite));
      if (pct === reported) return;
      reported = pct;
      onProgress(pct);
    },
  );
  const result = await task.downloadAsync().catch(() => undefined);
  // An error page also "downloads" successfully, so the status matters.
  if (result?.status !== 200) {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
    throw new Error('The download failed. Check your connection and free space, then try again.');
  }
  downloadedUrl = apkUrl;
  onProgress(100);
}

export async function downloadAndInstallUpdate(apkUrl: string, onProgress: (pct: number) => void): Promise<void> {
  if (!canSelfUpdate) return;

  const target = `${FileSystem.cacheDirectory}progress-graph-update.apk`;
  await download(apkUrl, target, onProgress);

  const contentUri = await FileSystem.getContentUriAsync(target);
  const { resultCode } = await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: 'application/vnd.android.package-archive',
  });
  // A successful install replaces the app, so returning "cancelled" means it didn't happen.
  if (resultCode === IntentLauncher.ResultCode.Canceled) throw new InstallNotCompletedError();
}

/** Android's "Install unknown apps" switch for this app. */
export async function openInstallPermissionSettings(): Promise<void> {
  if (!canSelfUpdate) return;
  const packageName = Constants.expoConfig?.android?.package;
  await IntentLauncher.startActivityAsync('android.settings.MANAGE_UNKNOWN_APP_SOURCES', {
    data: packageName ? `package:${packageName}` : undefined,
  });
}
