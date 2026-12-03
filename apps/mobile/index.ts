import 'expo-router/entry';

import { Platform } from 'react-native';

// Registers the headless JS task Android runs to draw the home screen widgets,
// including while the app itself is closed. Required here so iOS never loads it.
if (Platform.OS === 'android') {
  /* eslint-disable @typescript-eslint/no-require-imports -- platform-gated lazy load */
  const { registerWidgetTaskHandler } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { widgetTaskHandler } =
    require('./src/widgets/widget-task-handler') as typeof import('./src/widgets/widget-task-handler');
  /* eslint-enable @typescript-eslint/no-require-imports */
  registerWidgetTaskHandler(widgetTaskHandler);
}
