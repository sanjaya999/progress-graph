/** One feature on All: its name, one true fact and a small drawing. While the bar is put together it says whether it is in there. */
import { memo } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { MaterialSymbol } from '../../components/MaterialSymbol';
import { T } from '../../components/ui';
import type { Fact } from '../../lib/allFacts';
import { FEATURES } from '../../lib/features';
import { haptics } from '../../lib/haptics';
import { isChoice } from '../../lib/navTabs';
import { useTheme } from '../../lib/theme';
import { paleLook, quietLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { SPACE } from '../../lib/tokens';
import type { Corners } from './corners';

export type TileId = keyof typeof FEATURES;

/** Where a tile stands, and what the page does with it. The same object between renders. */
export interface Place {
  width: number;
  height: number;
  corners: Corners;
}

export interface Editing {
  on: boolean;
  /** From 0 to 1 while the bar is put together. */
  value: Animated.Value;
  isIn: (id: TileId) => boolean;
  /** Opens a tile, or puts it in the bar and takes it out. */
  press: (id: TileId) => void;
}

const PIN = 32;
/** How much of a drawing stays while the bar is put together. */
const FAINT = 0.28;

export const Tile = memo(function Tile({
  id,
  place,
  editing,
  tint,
  fact,
  off,
  alert,
  staged,
  art,
}: {
  id: TileId;
  place: Place;
  editing: Editing;
  tint: Tint;
  /** Undefined while it loads, null when it could not be. */
  fact: Fact | null | undefined;
  /** Not switched on yet: what tapping it does. */
  off?: string;
  /** The line under the number in the color of what is missed or over. */
  alert?: boolean;
  /** On the theme's own color, for the one tile that stands out. */
  staged?: boolean;
  /** At the right, and how wide it is. */
  art?: { node: ReactNode; width: number; bottom: number; right: number };
}) {
  const { colors, surfaces } = useTheme();
  const { name, icon, pitch } = FEATURES[id];
  const { on, value, press } = editing;
  const choice = isChoice(id);
  const isIn = on && editing.isIn(id);
  const line = alert ? colors.miss : tint.tone;
  // A picture that would stand on the words stays away.
  const room = place.width - 2 * SPACE.lg - (art && !off ? art.width + art.right - SPACE.lg + SPACE.sm : 0);
  const says = off ? `${name}, ${pitch}` : fact ? `${name}, ${fact.big} ${fact.sub}` : name;
  const label = on && choice ? `${isIn ? `Take ${name} out of` : `Put ${name} in`} the bar` : off ? `${says} ${off}` : says;
  const quiet = quietLook(colors);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on ? { selected: isIn, disabled: !choice } : undefined}
      disabled={on && !choice}
      onPress={() => {
        if (!on) haptics.tap();
        press(id);
      }}
      android_ripple={{ color: colors.hairline }}
      style={[styles.tile, place.corners, { minHeight: place.height, width: place.width, backgroundColor: isIn ? paleLook(tint, colors).fill : staged ? colors.stage : surfaces.card }]}
    >
      {art && !off ? (
        <Animated.View pointerEvents="none" style={[styles.art, { right: art.right, bottom: art.bottom, opacity: value.interpolate({ inputRange: [0, 1], outputRange: [1, FAINT] }) }]}>
          {art.node}
        </Animated.View>
      ) : null}
      <View style={[styles.head, on && choice && styles.pinned]}>
        <MaterialSymbol name={icon} color={tint.tone} filled />
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3} style={styles.name}>
          {name}
        </T>
      </View>
      {off ? (
        <>
          <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.pitch}>
            {pitch}
          </T>
          <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={tint.tone} style={styles.turnOn}>
            {off}
          </T>
        </>
      ) : (
        <View style={{ width: room }}>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.3} style={styles.big}>
            {fact === undefined ? ' ' : (fact?.big ?? '—')}
          </T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.3} color={line} style={styles.sub}>
            {fact === undefined ? ' ' : (fact?.sub ?? 'no connection')}
          </T>
        </View>
      )}
      {choice ? (
        <Animated.View pointerEvents="none" style={[styles.pin, { opacity: value, transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
          <Badge
            shape={isIn ? 'sun' : 'circle'}
            size={PIN}
            fill={isIn ? tint.tone : staged ? tint.soft : quiet.fill}
            ink={isIn ? tint.onTone : staged ? tint.onSoft : quiet.ink}
            icon={isIn ? Tick : Plus}
          />
        </Animated.View>
      ) : null}
    </Pressable>
  );
});

const Stroke = ({ d, ink }: { d: string; ink: string }) => (
  <Svg width={19} height={19} viewBox="0 0 24 24">
    <Path d={d} stroke={ink} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </Svg>
);
const Tick = (ink: string) => <Stroke d="M5 12.5l4.5 4.5L19 7.5" ink={ink} />;
const Plus = (ink: string) => <Stroke d="M5 12h14M12 5v14" ink={ink} />;

const styles = StyleSheet.create({
  tile: { overflow: 'hidden', paddingHorizontal: SPACE.lg, paddingTop: 14, paddingBottom: 14, justifyContent: 'space-between' },
  art: { position: 'absolute' },
  head: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 9 },
  // Clear of the pin at the right.
  pinned: { paddingRight: PIN - SPACE.sm },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  big: { fontSize: 27, lineHeight: 32, fontWeight: '700', letterSpacing: -0.54 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  pitch: { flexGrow: 1, fontSize: 15, lineHeight: 20, paddingTop: 6, paddingBottom: 10 },
  turnOn: { fontSize: 16, lineHeight: 20, fontWeight: '700' },
  pin: { position: 'absolute', right: 10, top: 10 },
});
