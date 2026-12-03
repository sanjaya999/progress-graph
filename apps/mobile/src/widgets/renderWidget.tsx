import type { WidgetInfo } from 'react-native-android-widget';

import type { WidgetState } from './data';
import { MomentumWidget } from './MomentumWidget';
import type { WidgetName } from './names';
import { MessageWidget } from './shared';
import { TodaySnapshotWidget } from './TodaySnapshotWidget';

export function renderWidgetByName(name: WidgetName, state: WidgetState, info: WidgetInfo) {
  if (state.kind === 'signedOut') {
    return <MessageWidget mode={state.mode} title="Sign in to sync" detail="Tap to open Progress Graph" />;
  }
  if (state.kind === 'unavailable') {
    return <MessageWidget mode={state.mode} title="Can’t sync yet" detail="Tap to open Progress Graph" />;
  }
  const shared = {
    mode: state.mode,
    summary: state.summary,
    offline: state.offline,
    outdated: state.outdated,
    height: info.height,
  };
  return name === 'MomentumWidget' ? (
    <MomentumWidget {...shared} width={info.width} />
  ) : (
    <TodaySnapshotWidget {...shared} nutritionEnabled={state.nutritionEnabled} />
  );
}
