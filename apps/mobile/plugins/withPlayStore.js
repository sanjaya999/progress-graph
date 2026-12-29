/**
 * Configures the Android native project for Google Play distribution:
 * - Writes `progressGraphDistribution=play` to gradle.properties so Gradle re-evaluating
 *   `app.config.ts` stays in Play mode even without APP_DISTRIBUTION set in the environment.
 * - Refuses to build while the local `screen-time` native module would be linked, so its code,
 *   restricted permissions (PACKAGE_USAGE_STATS, SYSTEM_ALERT_WINDOW, FOREGROUND_SERVICE_SPECIAL_USE),
 *   FocusService/FocusReceiver, and broad `<queries>` ACTION_MAIN intent are absent from the AAB.
 * - Strips blocked permissions from the merged manifest via `tools:node="remove"` as defense in depth.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withGradleProperties, withSettingsGradle } = require('expo/config-plugins');

const EXCLUDED_MODULES = ['screen-time'];

const PLAY_BLOCKED_PERMISSIONS = [
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.PACKAGE_USAGE_STATS',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.health.READ_EXERCISE_ROUTES',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_MEDIA_VIDEO',
];

/**
 * Autolinking takes every module in `modules/` that has this file and ignores `exclude` for them
 * (expo-modules-autolinking, findModules.js). So a Play build deletes the file first, and this
 * stops a build that forgot to.
 */
function assertModulesLeftOut(projectRoot, excluded = EXCLUDED_MODULES) {
  for (const name of excluded) {
    const config = path.join(projectRoot, 'modules', name, 'expo-module.config.json');
    if (fs.existsSync(config)) throw new Error(`withPlayStore: delete ${config} before a Play build, or ${name} is built in.`);
  }
}

function withPlayStore(config) {
  config = withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'progressGraphDistribution'),
    );
    mod.modResults.push({
      type: 'property',
      key: 'progressGraphDistribution',
      value: 'play',
    });
    return mod;
  });

  config = withSettingsGradle(config, (mod) => {
    assertModulesLeftOut(mod.modRequest.projectRoot);
    return mod;
  });

  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    manifest['uses-permission'] = manifest['uses-permission'] || [];

    for (const name of PLAY_BLOCKED_PERMISSIONS) {
      const existing = manifest['uses-permission'].find((item) => item.$?.['android:name'] === name);
      if (existing) {
        existing.$['tools:node'] = 'remove';
      } else {
        manifest['uses-permission'].push({
          $: {
            'android:name': name,
            'tools:node': 'remove',
          },
        });
      }
    }

    return mod;
  });

  return config;
}

withPlayStore.PLAY_BLOCKED_PERMISSIONS = PLAY_BLOCKED_PERMISSIONS;
withPlayStore.EXCLUDED_MODULES = EXCLUDED_MODULES;
withPlayStore.assertModulesLeftOut = assertModulesLeftOut;

module.exports = withPlayStore;
