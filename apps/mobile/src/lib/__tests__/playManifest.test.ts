import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import {
  DEFAULT_ALLOWLIST_PATH,
  checkPlayManifest,
  parseMergedManifestXml,
} from '../../../scripts/check-play-manifest.ts';
import type { PlayManifestAllowlist } from '../../../scripts/check-play-manifest.ts';
import { isSelfUpdateAllowed, resolveDistribution } from '../distributionCore.ts';

interface PlayStorePlugin {
  assertModulesLeftOut: (projectRoot: string) => void;
}

const require = createRequire(import.meta.url);
const withPlayStore = require('../../../plugins/withPlayStore.js') as PlayStorePlugin;

const allowlist = JSON.parse(readFileSync(DEFAULT_ALLOWLIST_PATH, 'utf8')) as PlayManifestAllowlist;

test('distribution resolves play only when explicitly set', () => {
  assert.equal(resolveDistribution({ distribution: 'play' }), 'play');
  assert.equal(resolveDistribution({ distribution: 'sideload' }), 'sideload');
  assert.equal(resolveDistribution({}), 'sideload');
  assert.equal(resolveDistribution(undefined), 'sideload');
  assert.equal(resolveDistribution(null), 'sideload');
});

test('self-update is allowed only on Android sideload builds', () => {
  assert.equal(isSelfUpdateAllowed('android', 'sideload'), true);
  assert.equal(isSelfUpdateAllowed('android', 'play'), false);
  assert.equal(isSelfUpdateAllowed('ios', 'sideload'), false);
  assert.equal(isSelfUpdateAllowed('ios', 'play'), false);
});

test('a Play build stops while the screen time module would still be linked', () => {
  const project = mkdtempSync(join(tmpdir(), 'play-'));
  const config = join(project, 'modules', 'screen-time', 'expo-module.config.json');
  mkdirSync(dirname(config), { recursive: true });
  writeFileSync(config, '{}');
  assert.throws(() => withPlayStore.assertModulesLeftOut(project), /screen-time/);
  rmSync(config);
  withPlayStore.assertModulesLeftOut(project);
  rmSync(project, { recursive: true });
});

test('Play manifest checker accepts allowlisted permissions and rejects unexpected ones', () => {
  const cleanXml = `
    <manifest xmlns:android="http://schemas.android.com/apk/res/android"
      package="com.sanjaya.progressgraph"
      android:versionCode="42"
      android:versionName="1.7.21"
      android:compileSdkVersion="36">
      <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36" />
      <uses-permission android:name="android.permission.INTERNET" />
      <!--<uses-permission android:name="com.android.launcher.permission.READ_SETTINGS"/>
      <uses-permission android:name="com.android.launcher.permission.INSTALL_SHORTCUT"/>-->
      <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
      <uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
      <uses-permission android:name="android.permission.health.READ_STEPS" />
      <uses-permission android:name="com.sanjaya.progressgraph.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" />
      <queries>
        <package android:name="com.google.android.apps.healthdata" />
      </queries>
      <application>
        <meta-data android:name="expo.modules.updates.ENABLED" android:value="false" />
        <service android:name="expo.modules.walktracker.WalkRecordingService" />
      </application>
    </manifest>
  `;
  const parsed = parseMergedManifestXml(cleanXml);
  assert.equal(parsed.targetSdkVersion, 36);
  assert.equal(parsed.updatesEnabled, 'false');
  assert.equal(checkPlayManifest(parsed, allowlist).ok, true);

  const dirtyXml = cleanXml.replace(
    '</manifest>',
    `
      <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
      <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
      <uses-permission android:name="android.permission.PACKAGE_USAGE_STATS" />
      <uses-permission android:name="android.permission.health.READ_EXERCISE_ROUTES" />
      <queries><intent><action android:name="android.intent.action.MAIN" /></intent></queries>
      <application>
        <meta-data android:name="expo.modules.updates.ENABLED" android:value="true" />
        <service android:name="expo.modules.screentime.FocusService" />
      </application>
    </manifest>
    `,
  );
  const badResult = checkPlayManifest(parseMergedManifestXml(dirtyXml), allowlist);
  assert.equal(badResult.ok, false);
  assert.deepEqual(badResult.unexpectedPermissions, [
    'android.permission.PACKAGE_USAGE_STATS',
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.USE_EXACT_ALARM',
    'android.permission.health.READ_EXERCISE_ROUTES',
  ]);
  assert.deepEqual(badResult.forbiddenQueries, ['android.intent.action.MAIN']);
  assert.deepEqual(badResult.forbiddenComponents, ['expo.modules.screentime.FocusService']);
  assert.ok(badResult.errors.some((e) => e.includes('expo.modules.updates.ENABLED')));
});
