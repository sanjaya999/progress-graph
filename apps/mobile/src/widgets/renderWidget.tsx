import type { WidgetInfo } from 'react-native-android-widget';

import type { WidgetState } from './data';
import { MomentumWidget } from './MomentumWidget';
import type { WidgetName } from './names';
import { MessageWidget } from './shared';
import { StreakWidget } from './StreakWidget';
import { TodaySnapshotWidget } from './TodaySnapshotWidget';
import { WaterWidget } from './WaterWidget';

type ReadyState = Extract<WidgetState, { kind: 'ready' }>;

const RENDERERS: Record<WidgetName, (state: ReadyState, info: WidgetInfo) => React.JSX.Element> = {
  MomentumWidget: (state, info) => <MomentumWidget {...state} width={info.width} height={info.height} />,
  TodaySnapshotWidget: (state, info) => <TodaySnapshotWidget {...state} height={info.height} />,
  StreakWidget: (state, info) => <StreakWidget {...state} height={info.height} />,
  WaterWidget: (state, info) =>
    state.nutritionEnabled ? (
      <WaterWidget {...state} width={info.width} />
    ) : (
      <MessageWidget mode={state.mode} title="Nutrition is off" detail="Turn it on in Profile to track water" />
    ),
};

export function renderWidgetByName(name: WidgetName, state: WidgetState, info: WidgetInfo) {
  if (state.kind === 'signedOut') {
    return <MessageWidget mode={state.mode} title="Sign in to sync" detail="Tap to open Progress Graph" />;
  }
  if (state.kind === 'unavailable') {
    return <MessageWidget mode={state.mode} title="Can’t sync yet" detail="Tap to open Progress Graph" />;
  }
  return RENDERERS[name](state, info);
}
