import { appLatestQuerySchema } from '@progress-graph/core';
import { describe, expect, it } from 'vitest';
import { latestReleaseBody, pickApkAsset, selectRelease } from '@/lib/app-release';
import type { GithubAsset, GithubRelease } from '@/lib/app-release';

function asset(name: string): GithubAsset {
  return { name, browser_download_url: `https://github.com/o/r/releases/download/t/${name}`, size: 1_000 };
}

function production(tag: string, extra: Partial<GithubRelease> = {}): GithubRelease {
  return {
    tag_name: tag,
    html_url: `https://github.com/o/r/releases/tag/${tag}`,
    draft: false,
    prerelease: false,
    assets: [asset(`progress-graph-${tag}.apk`), asset('progress-graph-latest.apk')],
    ...extra,
  };
}

function staging(run: number, extra: Partial<GithubRelease> = {}): GithubRelease {
  const tag = `android-staging-v1.1.${run}`;
  return {
    tag_name: tag,
    html_url: `https://github.com/o/r/releases/tag/${tag}`,
    draft: false,
    prerelease: true,
    assets: [asset(`progress-graph-${tag}.apk`), asset('progress-graph-staging-latest.apk')],
    ...extra,
  };
}

/** Newest first, the order GitHub's release list uses. */
const MIXED: GithubRelease[] = [
  staging(30),
  staging(29, { draft: true }),
  production('android-v1.1.28'),
  staging(27),
  production('v1.1.20'),
];

describe('channel query', () => {
  it('defaults a missing channel to production', () => {
    expect(appLatestQuerySchema.parse({})).toEqual({ channel: 'production' });
  });

  it('accepts both channels and ignores unrelated params', () => {
    expect(appLatestQuerySchema.parse({ channel: 'staging', t: '1' }).channel).toBe('staging');
    expect(appLatestQuerySchema.parse({ channel: 'production' }).channel).toBe('production');
  });

  it('rejects unknown channels instead of guessing', () => {
    for (const channel of ['Staging', 'beta', '', 'production ']) {
      expect(appLatestQuerySchema.safeParse({ channel }).success).toBe(false);
    }
  });
});

describe('production channel', () => {
  it('skips staging prereleases and drafts and returns the newest production release', () => {
    const body = latestReleaseBody('production', selectRelease('production', MIXED));
    expect(body).toMatchObject({
      available: true,
      version: '1.1.28',
      tagName: 'android-v1.1.28',
      apkUrl: expect.stringMatching(/\/progress-graph-android-v1\.1\.28\.apk$/),
      channel: 'production',
      packageName: 'com.sanjaya.progressgraph',
    });
  });

  it('refuses a staging release even if GitHub returns it as latest', () => {
    expect(selectRelease('production', [staging(30)])).toBeNull();
    expect(selectRelease('production', [staging(30, { prerelease: false })])).toBeNull();
    expect(selectRelease('production', [production('android-v1.1.31', { prerelease: true })])).toBeNull();
    expect(latestReleaseBody('production', null)).toEqual({
      available: false,
      version: null,
      tagName: null,
      apkUrl: null,
      channel: 'production',
      packageName: 'com.sanjaya.progressgraph',
    });
  });

  it('never picks a staging APK, even inside a production release', () => {
    const assets = [asset('progress-graph-staging-latest.apk'), asset('progress-graph-android-staging-v1.1.9.apk')];
    expect(pickApkAsset('production', assets)).toBeNull();
    expect(pickApkAsset('production', [...assets, asset('progress-graph-latest.apk')])?.name).toBe('progress-graph-latest.apk');
    expect(latestReleaseBody('production', production('android-v1.1.9', { assets })).available).toBe(false);
  });

  it('keeps every field older APKs read', () => {
    const body = latestReleaseBody('production', production('v1.1.20', { name: 'Release', body: 'Notes', published_at: '2026-12-01T00:00:00Z' }));
    expect(body).toEqual({
      available: true,
      version: '1.1.20',
      tagName: 'v1.1.20',
      name: 'Release',
      releaseNotes: 'Notes',
      apkUrl: 'https://github.com/o/r/releases/download/t/progress-graph-v1.1.20.apk',
      apkSizeBytes: 1_000,
      publishedAt: '2026-12-01T00:00:00Z',
      releaseUrl: 'https://github.com/o/r/releases/tag/v1.1.20',
      channel: 'production',
      packageName: 'com.sanjaya.progressgraph',
    });
  });
});

describe('staging channel', () => {
  it('returns the newest non-draft staging prerelease with its versioned APK', () => {
    const body = latestReleaseBody('staging', selectRelease('staging', MIXED));
    expect(body).toMatchObject({
      available: true,
      version: '1.1.30',
      tagName: 'android-staging-v1.1.30',
      apkUrl: expect.stringMatching(/\/progress-graph-android-staging-v1\.1\.30\.apk$/),
      channel: 'staging',
      packageName: 'com.sanjaya.progressgraph.staging',
    });
  });

  it('never returns a production release', () => {
    expect(selectRelease('staging', [production('android-v1.1.28'), production('v1.1.20')])).toBeNull();
    expect(selectRelease('staging', [production('android-v1.1.28', { prerelease: true })])).toBeNull();
    expect(selectRelease('staging', [staging(30, { prerelease: false })])).toBeNull();
    expect(selectRelease('staging', [staging(30, { draft: true })])).toBeNull();
    expect(latestReleaseBody('staging', null)).toMatchObject({ available: false, apkUrl: null, channel: 'staging' });
  });

  it('never picks a production APK, falling back to the staging latest copy', () => {
    expect(pickApkAsset('staging', [asset('progress-graph-latest.apk'), asset('progress-graph-v1.1.20.apk')])).toBeNull();
    expect(pickApkAsset('staging', [asset('progress-graph-latest.apk'), asset('progress-graph-staging-latest.apk')])?.name)
      .toBe('progress-graph-staging-latest.apk');
    expect(latestReleaseBody('staging', staging(31, { assets: [asset('progress-graph-latest.apk')] })).available).toBe(false);
  });
});

describe('channel isolation across every release', () => {
  it('assigns each release to at most one channel', () => {
    for (const release of MIXED) {
      const prod = selectRelease('production', [release]);
      const stage = selectRelease('staging', [release]);
      expect(prod && stage).toBeNull();
    }
  });
});
