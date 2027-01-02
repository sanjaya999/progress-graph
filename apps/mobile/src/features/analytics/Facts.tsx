/** The three facts under the map: average, streak and perfect days. */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import type { Fact } from '../../lib/analyticsView';
import { useTheme } from '../../lib/theme';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';

export const Facts = memo(function Facts({ facts, tone }: { facts: readonly Fact[]; tone: string }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={styles.row}>
      {facts.map(({ name, value, sub }, index) => (
        <View
          key={name}
          accessible
          accessibilityLabel={`${name}: ${value}, ${sub}`}
          style={[styles.fact, { backgroundColor: surfaces.card }, index === 0 && styles.first, index === facts.length - 1 && styles.last]}
        >
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.name}>
            {name}
          </T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={1.15} style={styles.value}>
            {value}
          </T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={tone} style={styles.sub}>
            {sub}
          </T>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: JOINT, marginHorizontal: SPACE.lg, marginTop: JOINT },
  fact: { flex: 1, paddingTop: 13, paddingBottom: 15, paddingLeft: SPACE.lg, paddingRight: SPACE.sm, borderRadius: RADIUS.sm },
  first: { borderBottomLeftRadius: RADIUS.ribbon },
  last: { borderBottomRightRadius: RADIUS.ribbon },
  name: { fontSize: 14, lineHeight: 19 },
  value: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.24 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
});
