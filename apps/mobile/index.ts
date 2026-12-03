import 'expo-router/entry';

import { Platform } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';

import { widgetTaskHandler } from './src/widgets/widget-task-handler';

// Registers the headless JS task Android runs to draw the home screen widgets,
// including while the app itself is closed.
if (Platform.OS === 'android') registerWidgetTaskHandler(widgetTaskHandler);
