/** Picks the GitHub Release and APK an installed app may update to. Production and staging never see each other's builds. */
import type { z } from 'zod';
import type { releaseChannelSchema } from '@progress-graph/core';

export type ReleaseChannel = z.infer<typeof releaseChannelSchema>;

export const STAGING_TAG_PREFIX = 'android-staging-';

export const PACKAGE_NAMES: Record<ReleaseChannel, string> = {
  production: 'com.sanjaya.progressgraph',
  staging: 'com.sanjaya.progressgraph.staging',
};

export interface GithubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GithubRelease {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  html_url: string;
  published_at?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubAsset[];
}

function normalizeVersion(tag: string): string {
  const match = tag.match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : tag.replace(/^[^0-9]*/, '');
}

export function isChannelRelease(channel: ReleaseChannel, release: GithubRelease): boolean {
  if (release.draft !== false) return false;
  const stagingTag = release.tag_name.startsWith(STAGING_TAG_PREFIX);
  return channel === 'staging'
    ? release.prerelease === true && stagingTag
    : release.prerelease === false && !stagingTag;
}

/** The release's own versioned APK, else its `*-latest.apk` copy, of this channel only. */
export function pickApkAsset(channel: ReleaseChannel, assets: GithubAsset[]): GithubAsset | null {
  const apks = assets.filter(({ name }) => {
    const lower = name.toLowerCase();
    return lower.endsWith('.apk') && lower.includes('staging') === (channel === 'staging');
  });
  return apks.find(({ name }) => !name.includes('latest')) ?? apks[0] ?? null;
}

/** GitHub lists newest first, so the first match wins. */
export function selectRelease(channel: ReleaseChannel, releases: GithubRelease[]): GithubRelease | null {
  return releases.find((release) => isChannelRelease(channel, release)) ?? null;
}

/** Body of `GET /api/app/latest`. `channel` and `packageName` are additive; older APKs ignore them. */
export function latestReleaseBody(channel: ReleaseChannel, release: GithubRelease | null) {
  const identity = { channel, packageName: PACKAGE_NAMES[channel] };
  if (!release) return { available: false, version: null, tagName: null, apkUrl: null, ...identity };

  const apk = pickApkAsset(channel, release.assets ?? []);
  return {
    available: Boolean(apk),
    version: normalizeVersion(release.tag_name),
    tagName: release.tag_name,
    name: release.name ?? release.tag_name,
    releaseNotes: release.body ?? '',
    apkUrl: apk?.browser_download_url ?? null,
    apkSizeBytes: apk?.size ?? null,
    publishedAt: release.published_at ?? null,
    releaseUrl: release.html_url,
    ...identity,
  };
}
