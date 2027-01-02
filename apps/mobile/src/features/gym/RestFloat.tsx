/** The rest above the bottom bar, while training is closed. A tap goes back to it. */
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { useBarSpace } from '../../components/BottomBar';
import { useCardWidth } from '../../components/graph/GraphCard';
import { T } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { glide } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import type { Tint } from '../../lib/tint';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { useNow } from './RestBar';
import { REST_STEP_MS, formatClock } from './workoutClock';
import type { RestPeriod } from './workoutClock';

const HEIGHT = 76;
/** What the page leaves free under its end while the rest is shown. */
export const REST_ROOM = HEIGHT + SPACE.sm;
/** How far it rises as it comes. */
const RISE = 24;

export function RestFloat({
  rest,
  next,
  tint,
  onOpen,
  onAdjust,
  onSkip,
}: {
  rest: RestPeriod;
  /** "Next: Lat Pulldown, set 2". */
  next: string;
  tint: Tint;
  onOpen: () => void;
  onAdjust: (byMs: number) => void;
  onSkip: () => void;
}) {
  const { colors } = useTheme();
  const barSpace = useBarSpace();
  const width = useCardWidth();
  const now = useNow(true);
  const left = Math.max(0, rest.endsAt - now);
  const share = rest.totalMs > 0 ? Math.min(1, left / rest.totalMs) : 0;

  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => glide(shown, 1), [shown]);
  const [held] = useState(() => new Animated.Value(share));
  useEffect(() => glide(held, share), [held, share]);

  const step = (label: string, words: string, color: string, onPress: () => void, wide = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.step, wide && styles.wide, { opacity: pressed ? 0.5 : 1 }]}
    >
      <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={color} style={styles.stepLabel}>
        {words}
      </T>
    </Pressable>
  );
  return (
    <Animated.View
      style={[
        styles.bar,
        {
          // Just above the bar itself, closer than what scrolls under it.
          bottom: barSpace - SPACE.sm + JOINT,
          backgroundColor: tint.stage,
          opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] }) }],
        },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: tint.soft, transform: [{ translateX: held.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] },
        ]}
      />
      <Pressable accessibilityRole="button" accessibilityLabel="Back to training" onPress={onOpen} style={styles.open}>
        <T
          accessibilityRole="timer"
          accessibilityLabel={`Rest, ${formatClock(left)} left`}
          maxFontSizeMultiplier={1.1}
          color={colors.ink}
          style={styles.clock}
        >
          {formatClock(left)}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={tint.onSoft} style={styles.next}>
          {next}
        </T>
      </Pressable>
      <View style={styles.steps}>
        {step('15 seconds less', '−15', tint.onSoft, () => onAdjust(-REST_STEP_MS))}
        {step('15 seconds more', '+15', tint.onSoft, () => onAdjust(REST_STEP_MS))}
        {step('Skip rest', 'Skip', colors.ink, onSkip, true)}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: SPACE.lg,
    right: SPACE.lg,
    height: HEIGHT,
    borderRadius: RADIUS.sheet,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACE.xl,
    paddingRight: 6,
  },
  open: { flex: 1, height: HEIGHT, justifyContent: 'center' },
  clock: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.3 },
  next: { fontSize: 14, lineHeight: 19 },
  steps: { flexDirection: 'row' },
  step: { width: 48, height: 56, alignItems: 'center', justifyContent: 'center' },
  wide: { width: 56 },
  stepLabel: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
});
