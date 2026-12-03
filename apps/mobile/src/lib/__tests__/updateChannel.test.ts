import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hasUpdateFor, isChannelApkUrl, isNewerVersion, isReleaseForChannel } from '../updateChannel.ts';
import type { AppChannel, LatestRelease } from '../updateChannel.ts';

const DOWNLOAD = 'https://github.com/sanjaya999/progress-graph/releases/download';

function productionRelease(extra: Partial<LatestRelease> = {}): LatestRelease {
  return {
    available: true,
    version: '1.1.28',
    tagName: 'android-v1.1.28',
    apkUrl: `${DOWNLOAD}/android-v1.1.28/progress-graph-android-v1.1.28.apk`,
    channel: 'production',
    packageName: 'com.sanjaya.progressgraph',
    ...extra,
  };
}

function stagingRelease(extra: Partial<LatestRelease> = {}): LatestRelease {
  return {
    available: true,
    version: '1.1.26',
    tagName: 'android-staging-v1.1.26',
    apkUrl: `${DOWNLOAD}/android-staging-v1.1.26/progress-graph-android-staging-v1.1.26.apk`,
    channel: 'staging',
    packageName: 'com.sanjaya.progressgraph.staging',
    ...extra,
  };
}

/** A body from the server before `?channel=` existed: production, with no identity fields. */
function legacyRelease(): LatestRelease {
  const { channel: _channel, packageName: _packageName, ...rest } = productionRelease();
  return rest;
}

test('compares versions numerically and ignores the -staging suffix', () => {
  assert.equal(isNewerVersion('1.1.26-staging', '1.1.25-staging'), true);
  assert.equal(isNewerVersion('1.1.26', '1.1.25-staging'), true);
  assert.equal(isNewerVersion('1.1.25-staging', '1.1.26-staging'), false);
  assert.equal(isNewerVersion('1.1.25-staging', '1.1.25-staging'), false);
  assert.equal(isNewerVersion('1.1.25', '1.1.25-staging'), false);
  assert.equal(isNewerVersion('v1.10.0', '1.9.9'), true);
  assert.equal(isNewerVersion('2.0.0', '10.0.0'), false);
  assert.equal(isNewerVersion('latest', '1.0.0'), false);
  assert.equal(isNewerVersion('1.2.0', 'unknown'), false);
});

test('production installs a newer production release', () => {
  assert.equal(hasUpdateFor(productionRelease(), 'production', '1.1.27'), true);
  assert.equal(hasUpdateFor(productionRelease(), 'production', '1.1.28'), false);
  assert.equal(hasUpdateFor(productionRelease({ available: false }), 'production', '1.1.0'), false);
  assert.equal(hasUpdateFor(productionRelease({ apkUrl: null }), 'production', '1.1.0'), false);
});

test('production still updates from a server that predates channels', () => {
  assert.equal(hasUpdateFor(legacyRelease(), 'production', '1.1.27'), true);
});

test('staging installs a newer staging release', () => {
  assert.equal(hasUpdateFor(stagingRelease(), 'staging', '1.1.25-staging'), true);
  assert.equal(hasUpdateFor(stagingRelease(), 'staging', '1.1.26-staging'), false);
  const latestCopy = stagingRelease({ apkUrl: `${DOWNLOAD}/android-staging-v1.1.26/progress-graph-staging-latest.apk` });
  assert.equal(hasUpdateFor(latestCopy, 'staging', '1.1.25-staging'), true);
});

test('staging rejects a server that ignores ?channel=staging and answers with production', () => {
  assert.equal(hasUpdateFor(legacyRelease(), 'staging', '1.0.0-staging'), false);
  assert.equal(hasUpdateFor(productionRelease(), 'staging', '1.0.0-staging'), false);
});

test('production never accepts any staging signal', () => {
  const cases: LatestRelease[] = [
    stagingRelease(),
    productionRelease({ channel: 'staging' }),
    productionRelease({ packageName: 'com.sanjaya.progressgraph.staging' }),
    productionRelease({ tagName: 'android-staging-v1.1.99' }),
    productionRelease({ apkUrl: `${DOWNLOAD}/android-v1.1.99/progress-graph-staging-latest.apk` }),
    productionRelease({ apkUrl: `${DOWNLOAD}/x/progress-graph-android-STAGING-v1.1.99.apk` }),
    productionRelease({ channel: 'beta' }),
    productionRelease({ tagName: null }),
  ];
  for (const release of cases) {
    assert.equal(isReleaseForChannel(release, 'production'), false, JSON.stringify(release));
    assert.equal(hasUpdateFor(release, 'production', '0.0.1'), false);
  }
});

test('staging never accepts any production signal', () => {
  const cases: LatestRelease[] = [
    productionRelease(),
    stagingRelease({ channel: 'production' }),
    stagingRelease({ channel: undefined }),
    stagingRelease({ packageName: 'com.sanjaya.progressgraph' }),
    stagingRelease({ tagName: 'android-v1.1.99' }),
    stagingRelease({ tagName: 'v1.1.99-staging' }),
    stagingRelease({ apkUrl: `${DOWNLOAD}/android-staging-v1.1.99/progress-graph-latest.apk` }),
    stagingRelease({ apkUrl: `${DOWNLOAD}/staging/progress-graph-android-v1.1.99.apk` }),
    stagingRelease({ apkUrl: null }),
  ];
  for (const release of cases) {
    assert.equal(isReleaseForChannel(release, 'staging'), false, JSON.stringify(release));
    assert.equal(hasUpdateFor(release, 'staging', '0.0.1-staging'), false);
  }
});

test('the download guard judges only the APK file name', () => {
  const staging = `${DOWNLOAD}/android-staging-v1.1.26/progress-graph-android-staging-v1.1.26.apk`;
  const production = `${DOWNLOAD}/android-v1.1.28/progress-graph-android-v1.1.28.apk`;
  const expectations: [string, AppChannel, boolean][] = [
    [staging, 'staging', true],
    [staging, 'production', false],
    [production, 'production', true],
    [production, 'staging', false],
    [`${production}?staging=1#staging`, 'production', true],
    [`${staging}?x=1`, 'staging', true],
  ];
  for (const [url, channel, expected] of expectations) {
    assert.equal(isChannelApkUrl(url, channel), expected, `${channel} ${url}`);
  }
});
