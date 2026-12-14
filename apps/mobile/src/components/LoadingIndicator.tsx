/**
 * Material 3 Expressive loading indicator: a filled shape in the theme's primary
 * color that morphs through soft polygons as it turns. The path is updated with
 * setNativeProps once per display frame, so it steps at 120 Hz without re-rendering.
 */
import { memo, useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { frameAt, framePath } from '../lib/loaderShapes';
import { useTheme } from '../lib/theme';
import { RADIUS } from '../lib/tokens';

export const LoadingIndicator = memo(function LoadingIndicator({
  size = 48,
  color,
  contained = false,
  style,
}: {
  size?: number;
  color?: string;
  /** Draws the shape on a round tonal container, for loading over content. */
  contained?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, surfaces } = useTheme();
  const path = useRef<Path>(null);
  // Material sizes the shape at 38 of 48 dp inside the container.
  const shape = Math.round(size * (38 / 48));

  useEffect(() => {
    let frame = 0;
    const start = Date.now();
    const tick = () => {
      path.current?.setNativeProps({ d: framePath(frameAt(Date.now() - start), shape) });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [shape]);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[
        { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
        contained && { borderRadius: RADIUS.pill, backgroundColor: surfaces.sunken },
        style,
      ]}
    >
      <Svg width={shape} height={shape}>
        <Path ref={path} d={framePath(frameAt(0), shape)} fill={color ?? colors.primary} />
      </Svg>
    </View>
  );
});
