import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { loadCachedWidgetState, loadWidgetState } from './data';
import { WIDGET_NAMES } from './names';
import type { WidgetName } from './names';
import { renderWidgetByName } from './renderWidget';

function isWidgetName(name: string): name is WidgetName {
  return (WIDGET_NAMES as readonly string[]).includes(name);
}

export async function widgetTaskHandler({
  widgetInfo,
  widgetAction,
  renderWidget,
}: WidgetTaskHandlerProps): Promise<void> {
  const name = widgetInfo.widgetName;
  if (!isWidgetName(name)) return;

  switch (widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED':
      // Draw something at once, then replace it with fresh data.
      renderWidget(renderWidgetByName(name, await loadCachedWidgetState(), widgetInfo));
      renderWidget(renderWidgetByName(name, await loadWidgetState(), widgetInfo));
      break;
    case 'WIDGET_UPDATE':
    case 'WIDGET_CLICK':
      // Link taps are handled natively; any other tap asks for a refresh.
      renderWidget(renderWidgetByName(name, await loadWidgetState(), widgetInfo));
      break;
    case 'WIDGET_DELETED':
      break;
  }
}
