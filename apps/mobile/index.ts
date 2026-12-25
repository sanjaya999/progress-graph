import 'expo-router/entry';

import { Platform } from 'react-native';

// Defines the tasks that fetch messages while the app is closed. Android runs them without a screen.
import './src/lib/social/tasks';

// Rings for a call that arrives while the app is closed.
import './src/features/calls/call';

// Registers the headless JS task Android runs to draw the home screen widgets,
// including while the app itself is closed. Required here so iOS never loads it.
if (Platform.OS === 'android') {
  /* eslint-disable @typescript-eslint/no-require-imports -- platform-gated lazy load */
  const { registerWidgetConfigurationScreen, registerWidgetTaskHandler } =
    require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { widgetTaskHandler } =
    require('./src/widgets/widget-task-handler') as typeof import('./src/widgets/widget-task-handler');
  const { WidgetConfigurationScreen } =
    require('./src/widgets/WidgetConfigurationScreen') as typeof import('./src/widgets/WidgetConfigurationScreen');
  /* eslint-enable @typescript-eslint/no-require-imports */
  registerWidgetTaskHandler(widgetTaskHandler);
  // The settings screen a widget's long-press menu opens.
  registerWidgetConfigurationScreen(WidgetConfigurationScreen);
}
