/** One of a few words in a track. The pill glides to the tapped one and follows a finger that drags it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';

import { haptics } from '../lib/haptics';
import { glide } from '../lib/motion';
import { slidTo, slidePath } from '../lib/slidePath';
import { useTheme } from '../lib/theme';
import type { Tint } from '../lib/tint';
import { CONTROL, RADIUS } from '../lib/tokens';
import { SlidingPill } from './SlidingPill';
import { T } from './ui';

/** How much longer the pill gets on its way, as a part of one place. */
const REACH = 0.18;
/** A finger that moves less is a tap. */
const DRAG_SLOP = 5;
/** With its track as tall as a button. */
const TALL = 42;

export function SlideChoice<Value extends string>({
  options,
  value,
  onChange,
  label,
  tint,
  track,
  tall = false,
  at: shared,
}: {
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
  /** What is chosen here, read out. */
  label: string;
  /** The pill and the words on it; the theme's own unless given. */
  tint?: Pick<Tint, 'tone' | 'onTone'>;
  /** The track, where it lies on a colored card. */
  track?: string;
  tall?: boolean;
  /** Where the pill is, from 0 to the last place, when something else follows or moves it too. Driven natively. */
  at?: Animated.Value;
}) {
  const { colors, surfaces } = useTheme();
  const count = options.length;
  const chosen = Math.max(0, options.findIndex((option) => option.value === value));
  const [inside, setInside] = useState(0);
  const step = inside / count;

  const height = tall ? TALL : CONTROL.segmented;
  const [own] = useState(() => new Animated.Value(chosen));
  const at = shared ?? own;
  useEffect(() => glide(at, chosen), [at, chosen]);
  const edges = useMemo(() => {
    const path = slidePath(Array.from({ length: count }, (_, index) => ({ left: index * step, right: (index + 1) * step })), step * REACH);
    const along = (outputRange: number[]) => at.interpolate({ inputRange: path.at, outputRange, extrapolate: 'clamp' });
    return { left: along(path.left), right: along(path.right) };
  }, [at, count, step]);

  const latest = useRef({ chosen, step, options, onChange });
  latest.current = { chosen, step, options, onChange };
  const pan = useMemo(() => {
    let from = 0;
    let to = 0;
    const settle = () => {
      const now = latest.current;
      const next = Math.round(to);
      // Also back to where it was, when the finger did not take it far enough.
      glide(at, next);
      if (next !== now.chosen) {
        haptics.select();
        now.onChange(now.options[next].value);
      }
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => {
        from = latest.current.chosen;
        to = from;
      },
      onPanResponderMove: (_, { dx }) => {
        const now = latest.current;
        to = slidTo(from, dx, now.step, now.options.length);
        at.setValue(to);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    });
  }, [at]);

  const words = (color: string) =>
    options.map((option) => (
      <T key={option.value} numberOfLines={1} maxFontSizeMultiplier={1.3} color={color} style={[styles.word, tall && styles.tallWord, { width: step }]}>
        {option.label}
      </T>
    ));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.track, { backgroundColor: track ?? surfaces.sunken }]} {...pan.panHandlers}>
      <View style={{ height }} onLayout={({ nativeEvent }) => setInside(nativeEvent.layout.width)}>
        {inside > 0 ? (
          <>
            <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.words, { height }]}>
              {words(colors.ink2)}
            </View>
            <SlidingPill left={edges.left} right={edges.right} width={inside} height={height} color={tint?.tone ?? surfaces.primary}>
              <View style={[styles.words, { height }]}>{words(tint?.onTone ?? colors.onPrimary)}</View>
            </SlidingPill>
          </>
        ) : null}
        <View style={styles.touch}>
          {options.map((option, index) => (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: index === chosen }}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => {
                haptics.select();
                onChange(option.value);
              }}
              style={styles.place}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: RADIUS.pill, padding: CONTROL.trackInset },
  words: { flexDirection: 'row', alignItems: 'center' },
  word: { textAlign: 'center', fontSize: 13, lineHeight: 18, fontWeight: '600' },
  tallWord: { fontSize: 15, lineHeight: 20 },
  touch: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  place: { flex: 1 },
});
