/**
 * The screen Android opens from a widget's long-press menu (Reconfigure / Edit
 * widget). It runs in its own activity, outside the app's navigator, so it
 * brings the providers the shared settings form needs.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { View } from 'react-native';
import type { WidgetConfigurationScreenProps } from 'react-native-android-widget';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { T } from '../components/ui';
import { ThemeProvider, useTheme } from '../lib/theme';
import { GUTTER, SPACE } from '../lib/tokens';
import type { WidgetConfig } from './config';
import { WIDGETS, isWidgetName } from './registry';
import type { WidgetName } from './registry';
import { drawWidget, widgetSource } from './renderWidget';
import { WidgetSettings } from './WidgetSettings';

function Settings({ name, widgetInfo, renderWidget, setResult }: WidgetConfigurationScreenProps & { name: WidgetName }) {
  const { surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  // The cached snapshot, so every pick redraws at once.
  const source = useMemo(() => widgetSource(false), []);
  const draw = useCallback(
    async (config: WidgetConfig) => renderWidget(await drawWidget(name, widgetInfo, source, config)),
    [name, widgetInfo, source, renderWidget],
  );

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top + SPACE.xl }}>
      <View style={{ paddingHorizontal: GUTTER, gap: SPACE.xs, marginBottom: SPACE.xl }}>
        <T variant="title">{WIDGETS[name].label}</T>
        <T variant="caption">Your widget changes as you pick.</T>
      </View>
      {/*
       * The widget is already on the home screen (configuration is optional), so both
       * ways out report "ok": a launcher may remove a widget whose setup was cancelled.
       */}
      <WidgetSettings name={name} widgetId={widgetInfo.widgetId} draw={draw} onDone={() => setResult('ok')} />
    </View>
  );
}

export function WidgetConfigurationScreen(props: WidgetConfigurationScreenProps) {
  const name = props.widgetInfo.widgetName;
  const known = isWidgetName(name);
  const { setResult } = props;
  useEffect(() => {
    if (!known) setResult('ok');
  }, [known, setResult]);
  if (!known) return <View />;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Settings {...props} name={name} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
