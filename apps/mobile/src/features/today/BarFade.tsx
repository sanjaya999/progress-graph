/** Fades the page into the canvas behind the floating bar. */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useKeyboardUp } from '../../lib/hooks';
import { useTheme } from '../../lib/theme';

export const BarFade = memo(function BarFade({ height }: { height: number }) {
  const { colors } = useTheme();
  // The bar makes way while typing, and a fade would cover the words.
  if (useKeyboardUp()) return null;
  return (
    <View pointerEvents="none" style={[styles.place, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="barFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.canvas} stopOpacity={0} />
            <Stop offset="0.48" stopColor={colors.canvas} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#barFade)" />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
