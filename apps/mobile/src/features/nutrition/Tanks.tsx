/** Protein, carbs and fat as tanks that fill, with what is left of each. */
import type { Nutrients } from '@progress-graph/core';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Rising } from '../../components/Badge';
import { useCardWidth } from '../../components/graph/GraphCard';
import { T } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { FOOD, against, fitOf, tankLooks } from '../../lib/nutritionView';
import { useTheme, useTint } from '../../lib/theme';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';

const HEIGHT = 128;
const GROWTH = 1.15;
/** Sizes of what was eaten and of its goal. */
const AMOUNT = 27;
const GOAL = 14;
const MACROS = [
  { key: 'protein', name: 'Protein' },
  { key: 'carbs', name: 'Carbs' },
  { key: 'fat', name: 'Fat' },
] as const;

export const Tanks = memo(function Tanks({ eaten, goal }: { eaten: Nutrients; goal: Nutrients }) {
  const { colors, mode } = useTheme();
  const tint = useTint(FOOD);
  const looks = tankLooks(tint, mode, colors);
  // One size for all three, from the longest, with a little to spare: the widths are an estimate.
  const room = (useCardWidth() - 2 * JOINT) / 3 - 20 - SPACE.xs;
  const fit = fitOf(MACROS.map(({ key }) => [{ text: formatNumber(eaten[key]), size: AMOUNT }, { text: ` / ${formatNumber(goal[key])} g`, size: GOAL }]), room);
  const grows = Math.max(1, Math.min(GROWTH, fit));
  const shrinks = Math.min(1, fit);
  return (
    <View style={styles.row}>
      {MACROS.map(({ key, name }, index) => {
        const { gap, over, level } = against(eaten[key], goal[key]);
        const { empty, fill, ink } = looks[index];
        const words = `${formatNumber(gap)} g ${over ? 'over' : 'left'}`;
        return (
          <View
            key={key}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`${name}, ${formatNumber(eaten[key])} of ${formatNumber(goal[key])} grams, ${words}`}
            style={[styles.tank, { backgroundColor: empty }, index === 0 && styles.first, index === 2 && styles.last]}
          >
            <Rising height={HEIGHT} level={level}>
              <View style={[styles.level, { backgroundColor: fill }]} />
            </Rising>
            {over ? <View style={[styles.brim, { backgroundColor: colors.miss }]} /> : null}
            <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={ink} style={styles.name}>
              {name}
            </T>
            <T numberOfLines={1} maxFontSizeMultiplier={grows} color={ink} style={[styles.amount, { fontSize: AMOUNT * shrinks }]}>
              {formatNumber(eaten[key])}
              <T maxFontSizeMultiplier={grows} color={ink} style={[styles.goal, { fontSize: GOAL * shrinks }]}>{` / ${formatNumber(goal[key])} g`}</T>
            </T>
            {/* Red words cannot be read on a full tank, so they stand on their own red. Made anew for it: Android gives a color that comes later square corners. */}
            <View key={String(over)} style={[styles.rest, over && { backgroundColor: colors.miss }]}>
              <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={over ? colors.canvas : ink} style={styles.left}>
                {words}
              </T>
            </View>
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: JOINT, paddingHorizontal: SPACE.lg, paddingTop: JOINT },
  tank: { flex: 1, height: HEIGHT, borderRadius: RADIUS.sm, overflow: 'hidden' },
  first: { borderBottomLeftRadius: RADIUS.ribbon },
  last: { borderBottomRightRadius: RADIUS.ribbon },
  level: { height: HEIGHT },
  brim: { position: 'absolute', left: 0, right: 0, top: 0, height: 5 },
  name: { position: 'absolute', left: 14, right: SPACE.xs, top: 12, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  amount: { position: 'absolute', left: 14, right: 6, bottom: 32, lineHeight: 32, fontWeight: '700', letterSpacing: -0.5 },
  // The line's height is that of its smallest part, which would cut the number.
  goal: { lineHeight: 32, fontWeight: '500', letterSpacing: 0 },
  rest: { position: 'absolute', left: SPACE.sm, bottom: 10, paddingHorizontal: 6, borderRadius: RADIUS.pill },
  left: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
});
