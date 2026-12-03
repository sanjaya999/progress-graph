import { Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';

import { loadWidgetState } from './data';
import { WIDGET_NAMES } from './names';
import { renderWidgetByName } from './renderWidget';

/** Redraws every placed widget. Resolves with how many were found; never rejects. */
export async function refreshWidgets(): Promise<number> {
  if (Platform.OS !== 'android') return 0;
  try {
    // One request serves every widget on the home screen.
    let state: ReturnType<typeof loadWidgetState> | undefined;
    let count = 0;
    await Promise.all(
      WIDGET_NAMES.map((name) =>
        requestWidgetUpdate({
          widgetName: name,
          renderWidget: async (info) => {
            count++;
            state ??= loadWidgetState();
            return renderWidgetByName(name, await state, info);
          },
        }),
      ),
    );
    return count;
  } catch {
    // The native module is absent in Expo Go; the app works without widgets.
    return 0;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Coalesces bursts of check-ins or water taps into a single redraw. */
export function scheduleWidgetRefresh(): void {
  if (Platform.OS !== 'android') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    refreshWidgets();
  }, 800);
}
