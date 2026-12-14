/**
 * Material 3 Expressive wavy loading indicator: a round-capped wavy arc in the theme's
 * primary color that grows, shrinks and spins, over a faint flat track. The paths are
 * updated with setNativeProps once per display frame, so it steps at 120 Hz without
 * re-rendering. Below 36 dp the wave flattens, as Material's small indicators do.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../lib/theme';
import { arcAt, arcPath, geometry, trackPath } from '../lib/wavyLoader';

export const LoadingIndicator = memo(function LoadingIndicator({
  size = 48,
  color,
  style,
}: {
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const arc = useRef<Path>(null);
  const track = useRef<Path>(null);
  const g = useMemo(() => geometry(size), [size]);
  const ink = color ?? colors.primary;

  useEffect(() => {
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      const now = arcAt(Date.now() - start);
      arc.current?.setNativeProps({ d: arcPath(now, g) });
      track.current?.setNativeProps({ d: trackPath(now, g) });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [g]);

  const first = arcAt(0);
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Path
          ref={track}
          d={trackPath(first, g)}
          stroke={ink}
          strokeOpacity={0.24}
          strokeWidth={g.stroke}
          strokeLinecap="round"
          fill="none"
        />
        <Path ref={arc} d={arcPath(first, g)} stroke={ink} strokeWidth={g.stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  );
});
