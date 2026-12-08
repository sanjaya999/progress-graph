import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { removeWidgetConfig } from './data';
import { isWidgetName } from './registry';
import { drawWidget, widgetSource } from './renderWidget';

export async function widgetTaskHandler({
  widgetInfo,
  widgetAction,
  renderWidget,
}: WidgetTaskHandlerProps): Promise<void> {
  if (widgetAction === 'WIDGET_DELETED') {
    // Android never reuses a widget id, so its settings would only pile up.
    await removeWidgetConfig(widgetInfo.widgetId);
    return;
  }
  const name = widgetInfo.widgetName;
  if (!isWidgetName(name)) return;

  switch (widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED':
      // Draw something at once, then replace it with fresh data.
      renderWidget(await drawWidget(name, widgetInfo, widgetSource(false)));
      renderWidget(await drawWidget(name, widgetInfo, widgetSource(true)));
      break;
    case 'WIDGET_UPDATE':
    case 'WIDGET_CLICK':
      // Link taps are handled natively; any other tap asks for a refresh.
      renderWidget(await drawWidget(name, widgetInfo, widgetSource(true)));
      break;
  }
}
