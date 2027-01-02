/** A shape with a few characters or an icon on it. With `level` it fills from the bottom, and the words stay readable on both halves. */
import { memo, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { glide } from '../lib/motion';
import { SHAPES, SHAPE_BOX } from '../lib/shapes';
import type { ShapeName } from '../lib/shapes';
import { T } from './ui';

interface Look {
  fill: string;
  ink: string;
}

export const Badge = memo(function Badge({
  shape,
  size = 50,
  fill,
  ink,
  label,
  sub,
  icon,
  level,
  empty,
  ring,
  type,
}: {
  shape: ShapeName;
  size?: number;
  /** The shape's color and that of the words or icon on it. Literal colors: SVG cannot paint a system color. */
  fill: string;
  ink: string;
  /** A few characters, such as "+8" or "3/5". */
  label?: string;
  /** A small second line under `label`, for a large badge. */
  sub?: string;
  /** Drawn in place of `label`, in the color it is given. */
  icon?: (ink: string) => ReactNode;
  /** From 0 to 1. Needs `empty`, the look of the part that is not filled yet. */
  level?: number;
  empty?: Look;
  /** A line around the shape, for the one that is now: today, or the set in front. */
  ring?: string;
  /** The size of `label`; from the badge's own size unless given. */
  type?: number;
}) {
  const face = (look: Look) => (
    <Face size={size} shape={shape} look={look} label={label} sub={sub} ring={ring} type={type}>
      {icon?.(look.ink)}
    </Face>
  );
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      {empty && level !== undefined ? (
        <>
          {face(empty)}
          <Rising height={size} level={level}>
            {face({ fill, ink })}
          </Rising>
        </>
      ) : (
        face({ fill, ink })
      )}
    </View>
  );
});

/**
 * Shows the lower `level` (0 to 1) of its content, `height` tall; also for tanks and water. The window moves down and what is in it moves up by as much,
 * so only transforms change and the native driver runs it.
 */
export function Rising({ height, level, children }: { height: number; level: number; children: ReactNode }) {
  const [filled] = useState(() => new Animated.Value(level));
  useEffect(() => glide(filled, level), [filled, level]);
  const [down, up] = [[height, 0], [-height, 0]].map((outputRange) => filled.interpolate({ inputRange: [0, 1], outputRange, extrapolate: 'clamp' }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.window, { transform: [{ translateY: down }] }]}>
      <Animated.View style={{ transform: [{ translateY: up }] }}>{children}</Animated.View>
    </Animated.View>
  );
}

function Face({ size, shape, look, label, sub, ring, type: given, children }: {
  size: number;
  shape: ShapeName;
  look: Look;
  label?: string;
  sub?: string;
  ring?: string;
  type?: number;
  children?: ReactNode;
}) {
  const large = size >= 80;
  const letters = label?.length ?? 0;
  const type = given ?? (large ? (letters > 5 ? 24 : 32) : Math.round(size * (letters > 3 ? 0.27 : 0.34)));
  return (
    <View style={[styles.face, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={SHAPE_BOX} style={styles.shape}>
        {/* A ring stands inside the same box, so the shape makes room for it. */}
        <Path d={SHAPES[shape]} fill={look.fill} {...(ring ? { stroke: ring, strokeWidth: 7, scale: 0.92 } : null)} />
      </Svg>
      {children}
      {label === undefined ? null : (
        <T allowFontScaling={false} numberOfLines={1} color={look.ink} style={[styles.label, { fontSize: type, lineHeight: Math.round(type * 1.15), letterSpacing: large ? -0.02 * type : 0 }]}>
          {label}
        </T>
      )}
      {sub === undefined ? null : (
        <T allowFontScaling={false} numberOfLines={1} color={look.ink} style={styles.sub}>
          {sub}
        </T>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  window: { overflow: 'hidden' },
  face: { alignItems: 'center', justifyContent: 'center' },
  shape: { position: 'absolute', left: 0, top: 0 },
  label: { fontWeight: '700' },
  sub: { fontSize: 14, lineHeight: 18, fontWeight: '500' },
});
