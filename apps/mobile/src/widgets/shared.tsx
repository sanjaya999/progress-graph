import Constants from 'expo-constants';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { PALETTES } from '../lib/palette';
import type { Palette, ThemeMode } from '../lib/palette';

const scheme = Constants.expoConfig?.scheme;
/** Opens this build: staging widgets launch Progress Graph Staging, not the production app. */
export const APP_URI = `${(Array.isArray(scheme) ? scheme[0] : scheme) ?? 'progressgraph'}://`;

export function cardStyle(colors: Palette) {
  return {
    width: 'match_parent' as const,
    height: 'match_parent' as const,
    backgroundColor: colors.raised,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.hairline,
  };
}

/** Signed-out and no-data states. */
export function MessageWidget({ mode, title, detail }: { mode: ThemeMode; title: string; detail: string }) {
  const colors = PALETTES[mode];
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{ ...cardStyle(colors), padding: 16, justifyContent: 'center', alignItems: 'center' }}
    >
      <TextWidget text={title} style={{ fontSize: 15, fontWeight: '700', color: colors.ink }} />
      <TextWidget
        text={detail}
        maxLines={2}
        style={{ fontSize: 12, color: colors.ink2, marginTop: 4, textAlign: 'center' }}
      />
    </FlexWidget>
  );
}
