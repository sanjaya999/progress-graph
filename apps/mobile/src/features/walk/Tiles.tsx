/** Small facts in a row under a card. Its last row takes the card's large corners; a tile with `onPress` is a button. */
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';

export interface TileFact {
  name: string;
  value: string;
  /** Beside the value, small, such as "km". */
  unit?: string;
  /** Under it, in the theme's color. */
  sub?: string;
  /** The value in words, where it reads badly, such as "–". */
  spoken?: string;
  onPress?: () => void;
}

export const Tiles = memo(function Tiles({ facts, ends = 'both', inset = true }: { facts: readonly TileFact[]; ends?: 'both' | 'right' | 'none'; inset?: boolean }) {
  const { colors, surfaces } = useTheme();
  const last = facts.length - 1;
  return (
    <View style={[styles.row, inset && styles.inset]}>
      {facts.map(({ name, value, unit, sub, spoken, onPress }, index) => (
        <Pressable
          key={name}
          accessible
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={`${name}: ${spoken ?? [value, unit].filter(Boolean).join(' ')}${sub ? `, ${sub}` : ''}`}
          disabled={!onPress}
          onPress={onPress}
          style={({ pressed }) => [
            styles.tile,
            { backgroundColor: surfaces.card, opacity: pressed ? 0.7 : 1 },
            index === 0 && ends === 'both' && styles.first,
            index === last && ends !== 'none' && styles.last,
          ]}
        >
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.name}>
            {name}
          </T>
          <T
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            maxFontSizeMultiplier={1.15}
            color={onPress ? colors.primary : undefined}
            style={onPress ? styles.action : styles.value}
          >
            {value}
            {unit ? <T maxFontSizeMultiplier={1.15} style={styles.unit}>{` ${unit}`}</T> : null}
          </T>
          {sub ? (
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.sub}>
              {sub}
            </T>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: JOINT, marginTop: JOINT },
  inset: { marginHorizontal: SPACE.lg },
  tile: { flex: 1, minHeight: 76, justifyContent: 'center', paddingVertical: 11, paddingLeft: SPACE.lg, paddingRight: SPACE.sm, borderRadius: RADIUS.sm },
  first: { borderBottomLeftRadius: RADIUS.ribbon },
  last: { borderBottomRightRadius: RADIUS.ribbon },
  name: { fontSize: 14, lineHeight: 19 },
  value: { fontSize: 24, lineHeight: 31, fontWeight: '700', letterSpacing: -0.24 },
  action: { fontSize: 16, lineHeight: 31, fontWeight: '700' },
  // The line of the value around it: Android gives both the smaller one and cuts the value's top off.
  unit: { fontSize: 15, lineHeight: 31, fontWeight: '500', letterSpacing: 0 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
});
