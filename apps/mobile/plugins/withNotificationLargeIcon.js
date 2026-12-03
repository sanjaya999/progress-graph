/**
 * Gives every local notification the launcher mark as its large icon.
 *
 * expo-notifications reads `expo.modules.notifications.large_notification_icon`
 * at runtime but its config plugin never writes it. The resource must be a
 * bitmap: the launcher mipmap is an adaptive-icon XML on Android 8+, which
 * BitmapFactory cannot decode.
 */
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const { copyFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');

const META_DATA = 'expo.modules.notifications.large_notification_icon';
const RESOURCE = 'notification_large_icon';

module.exports = function withNotificationLargeIcon(config, { icon }) {
  config = withDangerousMod(config, [
    'android',
    (modConfig) => {
      const { projectRoot, platformProjectRoot } = modConfig.modRequest;
      const folder = join(platformProjectRoot, 'app/src/main/res/drawable-nodpi');
      mkdirSync(folder, { recursive: true });
      copyFileSync(join(projectRoot, icon), join(folder, `${RESOURCE}.png`));
      return modConfig;
    },
  ]);
  return withAndroidManifest(config, (modConfig) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, META_DATA, `@drawable/${RESOURCE}`, 'resource');
    return modConfig;
  });
};
