import type { ConfigContext, ExpoConfig } from 'expo/config';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { WithAndroidWidgetsParams } from 'react-native-android-widget';

const widgets: WithAndroidWidgetsParams = {
  widgets: [
    {
      // Names must match src/widgets/names.ts.
      name: 'MomentumWidget',
      label: 'Momentum',
      description: 'Momentum Index, 7-day change and today’s score',
      minWidth: '250dp',
      minHeight: '110dp',
      targetCellWidth: 4,
      targetCellHeight: 2,
      maxResizeWidth: '400dp',
      maxResizeHeight: '220dp',
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-momentum-preview.png',
      updatePeriodMillis: 1800000,
    },
    {
      name: 'TodaySnapshotWidget',
      label: 'Today Snapshot',
      description: 'Today’s goals, calories left and protein',
      minWidth: '250dp',
      minHeight: '110dp',
      targetCellWidth: 4,
      targetCellHeight: 2,
      maxResizeWidth: '400dp',
      maxResizeHeight: '220dp',
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-today-preview.png',
      updatePeriodMillis: 1800000,
    },
    {
      name: 'StreakWidget',
      label: 'Streak',
      description: 'Day streak, today’s check-ins and Momentum Index',
      minWidth: '110dp',
      minHeight: '110dp',
      targetCellWidth: 2,
      targetCellHeight: 2,
      maxResizeWidth: '220dp',
      maxResizeHeight: '220dp',
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-streak-preview.png',
      updatePeriodMillis: 1800000,
    },
    {
      name: 'WaterWidget',
      label: 'Hydration',
      description: 'Water against today’s target, with calories and protein',
      minWidth: '250dp',
      minHeight: '110dp',
      targetCellWidth: 4,
      targetCellHeight: 2,
      maxResizeWidth: '400dp',
      maxResizeHeight: '220dp',
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-water-preview.png',
      updatePeriodMillis: 1800000,
    },
  ],
};

/**
 * Gradle and Xcode evaluate this file again to embed `Constants.expoConfig`.
 * Read the generated version when APP_VERSION was set only for `expo prebuild`.
 */
function prebuilt(projectRoot: string, pattern: RegExp): string | undefined {
  const gradle = join(projectRoot, 'android/app/build.gradle');
  return existsSync(gradle) ? pattern.exec(readFileSync(gradle, 'utf8'))?.[1] : undefined;
}

/** The same fallback for iOS, from the Info.plist that prebuild wrote. */
function prebuiltIosVersion(projectRoot: string): string | undefined {
  const ios = join(projectRoot, 'ios');
  if (!existsSync(ios)) return undefined;
  const plist = readdirSync(ios)
    .map((name) => join(ios, name, 'Info.plist'))
    .find((path) => existsSync(path));
  if (!plist) return undefined;
  return /<key>CFBundleShortVersionString<\/key>\s*<string>(\d[^<]*)<\/string>/.exec(readFileSync(plist, 'utf8'))?.[1];
}

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const isStaging =
    process.env.APP_VARIANT === 'staging' ||
    prebuilt(projectRoot, /applicationId "([^"]+)"/)?.endsWith('.staging') === true;
  const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || 'https://progress-graph.vercel.app').replace(/\/+$/, '');

  return {
    ...config,
    name: isStaging ? 'Progress Graph Staging' : 'Progress Graph',
    slug: 'progress-graph',
    version:
      process.env.APP_VERSION ||
      prebuilt(projectRoot, /versionName "([^"]+)"/) ||
      prebuiltIosVersion(projectRoot) ||
      '1.5.0',
    scheme: isStaging ? 'progressgraph-staging' : 'progressgraph',
    orientation: 'portrait',
    icon: './assets/icon.png',
    // The in-app theme toggle drives the native appearance; light is the default.
    userInterfaceStyle: 'automatic',
    jsEngine: 'hermes',
    runtimeVersion: '1.2.2',
    updates: {
      enabled: true,
      url: `${apiBaseUrl}/api/updates/manifest`,
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      requestHeaders: { 'expo-channel-name': isStaging ? 'staging' : 'production' },
    },
    newArchEnabled: true,
    platforms: ['android', 'ios'],
    extra: {
      ...config.extra,
      appVariant: isStaging ? 'staging' : 'production',
    },
    ios: {
      bundleIdentifier: isStaging ? 'com.sanjaya.progressgraph.staging' : 'com.sanjaya.progressgraph',
      supportsTablet: true,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        CADisableMinimumFrameDurationOnPhone: true,
      },
    },
    android: {
      package: isStaging ? 'com.sanjaya.progressgraph.staging' : 'com.sanjaya.progressgraph',
      versionCode: Number(
        process.env.ANDROID_VERSION_CODE || prebuilt(projectRoot, /versionCode (\d+)/) || 1,
      ),
      // Lets the in-app updater hand a downloaded APK to Android's installer.
      permissions: ['android.permission.REQUEST_INSTALL_PACKAGES'],
      predictiveBackGestureEnabled: true,
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        monochromeImage: './assets/adaptive-icon.png',
        backgroundColor: '#000000',
      },
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 140,
          backgroundColor: '#FFFFFF',
          dark: { image: './assets/splash-icon-dark.png', backgroundColor: '#000000' },
        },
      ],
      [
        'expo-notifications',
        { icon: './assets/notification-icon.png', color: '#111111', defaultChannel: 'checkin' },
      ],
      ['./plugins/withNotificationLargeIcon', { icon: './assets/notification-large-icon.png' }],
      [
        'expo-image-picker',
        {
          photosPermission: 'Progress Graph opens your photos when you attach one to an assistant message.',
          cameraPermission: 'Progress Graph uses the camera when you photograph a meal or a nutrition label for the assistant.',
          // Photos only: no video, so no microphone.
          microphonePermission: false,
        },
      ],
      ['react-native-android-widget', widgets],
      './plugins/withHighRefreshRate',
    ],
  };
};
