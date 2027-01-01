/** Small facts under a card, two beside each other. The outer corners follow the card's. */
import { Children } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';

export function Tiles({ children }: { children: ReactNode }) {
  const { surfaces } = useTheme();
  const tiles = Children.toArray(children);
  const last = tiles.length - 1;
  // With an odd one the last takes the whole width.
  const alone = tiles.length % 2 === 1;
  return (
    <View style={styles.grid}>
      {tiles.map((tile, index) => (
        <View
          key={index}
          style={[
            styles.tile,
            { backgroundColor: surfaces.card },
            alone && index === last ? styles.whole : styles.half,
            index === (alone ? last : last - 1) && styles.left,
            index === last && styles.right,
          ]}
        >
          {tile}
        </View>
      ))}
    </View>
  );
}

export function Tile({ name, value, sub, color, large = false, onPress }: { name: string; value: string; sub: string; color: string; large?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${name}: ${value}, ${sub}`}
      disabled={!onPress}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={large ? styles.largeBody : styles.body}
    >
      <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={colors.ink2} style={large ? styles.largeName : styles.name}>
        {name}
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2} style={[styles.value, large && styles.largeValue]}>
        {value}
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3} color={color} style={[styles.sub, large && styles.largeSub]}>
        {sub}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: JOINT, marginHorizontal: SPACE.lg, marginTop: JOINT },
  tile: { borderRadius: RADIUS.sm, overflow: 'hidden' },
  // The rest of the row grows into what the gap leaves.
  half: { flexBasis: '40%', flexGrow: 1 },
  whole: { flexBasis: '100%' },
  left: { borderBottomLeftRadius: RADIUS.ribbon },
  right: { borderBottomRightRadius: RADIUS.ribbon },
  body: { paddingHorizontal: 14, paddingVertical: SPACE.md },
  largeBody: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: SPACE.lg },
  name: { fontSize: 13, lineHeight: 18 },
  largeName: { fontSize: 14, lineHeight: 19 },
  value: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  largeValue: { fontSize: 21, lineHeight: 27 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  largeSub: { fontSize: 15, lineHeight: 20 },
});
