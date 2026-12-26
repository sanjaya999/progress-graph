/**
 * Adds the mandatory Health Connect permission rationale intent filters to
 * AndroidManifest.xml (Android 13 ACTION_SHOW_PERMISSIONS_RATIONALE and
 * Android 14+ VIEW_PERMISSION_USAGE activity-alias).
 */
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withHealthConnect(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    manifest['uses-sdk'] = manifest['uses-sdk'] || [];
    const hasOverride = manifest['uses-sdk'].some((u) =>
      String(u.$?.['tools:overrideLibrary'] || '').includes('androidx.health.connect.client'),
    );
    if (!hasOverride) {
      manifest['uses-sdk'].push({ $: { 'tools:overrideLibrary': 'androidx.health.connect.client' } });
    }

    const app = manifest.application?.[0];
    if (!app) return mod;

    // Android 13 and below: rationale filter on MainActivity.
    const mainActivity = app.activity?.find(
      (a) => a.$?.['android:name'] === '.MainActivity' || a.$?.['android:name']?.endsWith('.MainActivity'),
    );
    if (mainActivity) {
      mainActivity['intent-filter'] = mainActivity['intent-filter'] || [];
      const hasRationale = mainActivity['intent-filter'].some((f) =>
        f.action?.some((a) => a.$?.['android:name'] === 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE'),
      );
      if (!hasRationale) {
        mainActivity['intent-filter'].push({
          action: [{ $: { 'android:name': 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE' } }],
        });
      }
    }

    // Android 14+: activity-alias for VIEW_PERMISSION_USAGE / HEALTH_PERMISSIONS.
    app['activity-alias'] = app['activity-alias'] || [];
    const aliasName = 'ViewPermissionUsageActivity';
    const hasAlias = app['activity-alias'].some((a) => a.$?.['android:name'] === aliasName);
    if (!hasAlias) {
      app['activity-alias'].push({
        $: {
          'android:name': aliasName,
          'android:exported': 'true',
          'android:targetActivity': '.MainActivity',
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    }

    return mod;
  });
};
