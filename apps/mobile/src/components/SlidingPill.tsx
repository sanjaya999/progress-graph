/**
 * A filled pill that slides and stretches over a row, showing `children` only where it stands. It
 * needs nothing but transforms, so the native driver runs it: two full-width layers clip each other,
 * one ending at the pill's left edge and one at its right.
 */
import { memo } from 'react';
import type { ReactNode } from 'react';
import { Animated, StyleSheet } from 'react-native';
import type { ColorValue } from 'react-native';

/** Any animated number: a value, or one derived from others. */
export type Motion = Animated.Value | Animated.AnimatedInterpolation<number>;

/** Critically damped: no bounce, and a step on every frame of a 120 Hz screen. */
export const SLIDE_SPRING = { stiffness: 230, damping: 2 * Math.sqrt(230), mass: 1, useNativeDriver: true } as const;

export const SlidingPill = memo(function SlidingPill({
  left,
  right,
  width,
  height,
  color,
  children,
}: {
  /** The pill's edges, from the left of the row. Keep the same objects between renders. */
  left: Motion;
  right: Motion;
  /** The row's own size. */
  width: number;
  height: number;
  color: ColorValue;
  /** The row as it looks inside the pill, laid out at the row's full width. */
  children: ReactNode;
}) {
  const round = height / 2;
  // `right - width` and `width - right`; interpolation goes on past both ends of its range.
  const before = right.interpolate({ inputRange: [0, width], outputRange: [-width, 0] });
  const after = right.interpolate({ inputRange: [0, width], outputRange: [width, 0] });
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        styles.layer,
        { width, height, borderTopLeftRadius: round, borderBottomLeftRadius: round, transform: [{ translateX: left }] },
      ]}
    >
      <Animated.View
        style={[
          styles.layer,
          {
            width,
            height,
            borderTopRightRadius: round,
            borderBottomRightRadius: round,
            backgroundColor: color,
            transform: [{ translateX: Animated.subtract<number>(before, left) }],
          },
        ]}
      >
        <Animated.View style={{ width, height, transform: [{ translateX: after }] }}>
          {children}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
});
