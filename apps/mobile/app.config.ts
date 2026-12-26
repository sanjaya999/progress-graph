import type { ConfigContext, ExpoConfig } from 'expo/config';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { WithAndroidWidgetsParams } from 'react-native-android-widget';

// Generated from src/widgets/registry.ts; see scripts/widget-catalog.ts.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- JSON beside a config Expo evaluates without a bundler
const widgets: WithAndroidWidgetsParams = { widgets: require('./src/widgets/catalog.json') };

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

const MICROPHONE_USE = 'Progress Graph uses the microphone for calls and voice messages.';

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const isStaging =
    process.env.APP_VARIANT === 'staging' ||
    prebuilt(projectRoot, /applicationId "([^"]+)"/)?.endsWith('.staging') === true;
  // Written by CI from a secret. Without it the app is built without Firebase and checks for messages itself.
  const googleServices = process.env.GOOGLE_SERVICES_JSON;
  const googleServicesFile = googleServices && existsSync(googleServices) ? googleServices : undefined;
  const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || 'https://progress-graph.vercel.app').replace(/\/+$/, '');

  return {
    ...config,
    name: isStaging ? 'Progress Graph Staging' : 'Progress Graph',
    slug: 'progress-graph',
    version:
      process.env.APP_VERSION ||
      prebuilt(projectRoot, /versionName "([^"]+)"/) ||
      prebuiltIosVersion(projectRoot) ||
      '1.0.0',
    scheme: isStaging ? 'progressgraph-staging' : 'progressgraph',
    orientation: 'portrait',
    icon: './assets/icon.png',
    // The in-app theme toggle drives the native appearance; light is the default.
    userInterfaceStyle: 'automatic',
    jsEngine: 'hermes',
    runtimeVersion: '1.1.31',
    updates: {
      enabled: true,
      url: `${apiBaseUrl}/api/updates/manifest`,
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      requestHeaders: { 'expo-channel-name': isStaging ? 'staging' : 'production' },
    },
    newArchEnabled: false,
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
        // A call goes on when the phone locks.
        UIBackgroundModes: ['audio'],
      },
    },
    android: {
      package: isStaging ? 'com.sanjaya.progressgraph.staging' : 'com.sanjaya.progressgraph',
      versionCode: Number(
        process.env.ANDROID_VERSION_CODE || prebuilt(projectRoot, /versionCode (\d+)/) || 1,
      ),
      // Lets the in-app updater hand a downloaded APK to Android's installer.
      permissions: ['android.permission.REQUEST_INSTALL_PACKAGES'],
      ...(googleServicesFile ? { googleServicesFile } : {}),
      // "Open in app" in reminder emails links to the site's /open, which Android
      // hands to this app once it checks the site's assetlinks.json. Only /open:
      // every other page of the site still opens in the browser.
      intentFilters: [
        ...['SEND', 'SEND_MULTIPLE'].map((action) => ({
          action,
          category: ['DEFAULT'],
          data: [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/epub+zip',
            'application/octet-stream',
          ].map((mimeType) => ({ mimeType })),
        })),
        {
          action: 'VIEW',
          autoVerify: true,
          category: ['BROWSABLE', 'DEFAULT'],
          data: [
            {
              scheme: 'https',
              host: isStaging ? 'progress-graph-staging.vercel.app' : 'progress-graph.vercel.app',
              pathPrefix: '/open',
            },
          ],
        },
      ],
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
          photosPermission: 'Progress Graph opens your photos when you attach one to an assistant message or a vault item.',
          cameraPermission: 'Progress Graph uses the camera when you photograph a meal or a nutrition label for the assistant, or a document for your vault.',
          // The microphone text and permission come from the calls plugin below. `false` here would
          // remove the permission from the whole Android app.
          microphonePermission: MICROPHONE_USE,
        },
      ],
      ['react-native-android-widget', widgets],
      [
        'expo-camera',
        {
          cameraPermission: 'Progress Graph uses the camera when you photograph a document for your vault.',
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
      [
        '@config-plugins/react-native-webrtc',
        {
          cameraPermission: 'Progress Graph uses the camera for video calls, and to photograph meals and documents.',
          microphonePermission: MICROPHONE_USE,
        },
      ],
      ['expo-local-authentication', { faceIDPermission: 'Progress Graph uses Face ID to unlock your vault.' }],
      // Checks for messages while the app is closed.
      'expo-background-fetch',
      '@maplibre/maplibre-react-native',
      './plugins/withHealthConnect',
      './plugins/withHighRefreshRate',
    ],
  };
};
