/** What a walk being recorded has so far: distance and time, its steps against the day's goal, pace and calories. */
import { memo, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { T } from '../../../components/ui';
import { glide } from '../../../lib/motion';
import { fitOf } from '../../../lib/nutritionView';
import { useTheme, useTint } from '../../../lib/theme';
import { RADIUS } from '../../../lib/tokens';
import { formatDistanceKm, formatWalkClock } from '../../../lib/walk/math';

/** `tall` stands them one above the other and as large as fits, where there is no map. */
export const DistanceAndTime = memo(function DistanceAndTime({ distanceM, movingMs, isStill, room, tall, small }: {
  distanceM: number;
  movingMs: number;
  /** The clock stands still. */
  isStill: boolean;
  /** The width they have. */
  room: number;
  tall: boolean;
  small: boolean;
}) {
  const { colors } = useTheme();
  const [far, unit] = formatDistanceKm(distanceM).split(' ');
  const time = formatWalkClock(movingMs);
  const sizes = tall ? { far: 112, unit: 30, time: 76 } : { far: small ? 54 : 62, unit: 20, time: small ? 44 : 50 };
  const first = [{ text: far, size: sizes.far }, { text: ` ${unit}`, size: sizes.unit }];
  const second = { text: time, size: sizes.time };
  const fits = Math.min(1, fitOf(tall ? [first, [second]] : [[...first, { text: '  ', size: sizes.time }, second]], room));
  const face = (size: number, color: string) => ({ color, fontSize: size * fits, lineHeight: Math.round(size * fits * 1.06), letterSpacing: -0.045 * size * fits });
  return (
    <View style={tall ? styles.tall : styles.beside}>
      <Text accessible accessibilityLabel={`Distance: ${far} ${unit}`} allowFontScaling={false} numberOfLines={1} style={[styles.number, face(sizes.far, colors.ink)]}>
        {far}
        <Text style={[styles.unit, { color: colors.ink2, fontSize: sizes.unit * fits }]}>{` ${unit}`}</Text>
      </Text>
      <Text accessible accessibilityLabel={`Time: ${time}`} allowFontScaling={false} numberOfLines={1} style={[styles.number, face(sizes.time, colors.ink), isStill && styles.still]}>
        {time}
      </Text>
    </View>
  );
});

/** The day's goal as a tank that fills from the left while you walk. */
export const StepsTank = memo(function StepsTank({ steps, word, level, small }: { steps: string; word: string; level: number; small: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const [width, setWidth] = useState(0);
  const [filled] = useState(() => new Animated.Value(level));
  useEffect(() => glide(filled, level), [filled, level]);
  return (
    <View
      accessible
      accessibilityLabel={[`Steps: ${steps}`, word].filter(Boolean).join(', ')}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={[styles.tank, { minHeight: small ? 60 : 72, backgroundColor: tint.stage }]}
    >
      {width > 0 ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: tint.soft, transform: [{ translateX: filled.interpolate({ inputRange: [0, 1], outputRange: [-width, 0], extrapolate: 'clamp' }) }] }]}
        />
      ) : null}
      <T numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.steps}>
        {steps}
        <T maxFontSizeMultiplier={1.15} style={[styles.small, styles.inNumber]}>
          {' steps'}
        </T>
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15} color={colors.ink} style={[styles.small, styles.word]}>
        {word}
      </T>
    </View>
  );
});

const styles = StyleSheet.create({
  beside: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 6, paddingBottom: 8 },
  tall: { alignItems: 'center', gap: 6 },
  number: { fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  unit: { fontWeight: '500', letterSpacing: 0 },
  still: { opacity: 0.55 },
  tank: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    overflow: 'hidden',
    borderTopLeftRadius: RADIUS.group,
    borderTopRightRadius: RADIUS.group,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  steps: { fontSize: 28, lineHeight: 36, fontWeight: '700', letterSpacing: -0.56 },
  small: { fontSize: 15, lineHeight: 20, fontWeight: '500', letterSpacing: 0 },
  /** The line of the number around it: Android would cut that one's top off. */
  inNumber: { lineHeight: 36 },
  word: { flexShrink: 1 },
});
