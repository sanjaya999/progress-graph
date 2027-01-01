/** Water for the day: how much of the target is in, and one glass more or less. */
import { Minus, Plus } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ErrorBanner, T } from '../../components/ui';
import { api } from '../../lib/api';
import { useResource } from '../../lib/hooks';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { filledTicks, litres } from '../../lib/water';
import { useWater } from '../nutrition/useWater';

const GLASS_ML = 250;
const TICKS = 10;

/** `version` changes when the page is refreshed. */
export const WaterCard = memo(function WaterCard({ dateKey, version }: { dateKey: string; version: number }) {
  const { colors, surfaces } = useTheme();
  const day = useResource(`nutrition:${dateKey}`, () => api.nutrition.day(dateKey), { keepPrevious: true });
  const { last, addWater, undoWater } = useWater(day, dateKey);
  const { data, error, placeholder, reload } = day;

  useEffect(() => {
    if (version > 0) void reload();
  }, [version, reload]);

  if (!data && error) return <ErrorBanner message={error} onRetry={reload} />;
  const waterMl = data?.summary.waterMl ?? 0;
  // After midnight yesterday's water stays, dimmed and inert, until the new day's arrives.
  const ready = data !== undefined && !placeholder;
  return (
    <>
      <ErrorBanner message={error} onRetry={reload} />
      <View style={[styles.card, { backgroundColor: surfaces.raised, opacity: placeholder ? 0.5 : 1 }]}>
        <View style={styles.words}>
          <T style={styles.title}>Water</T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} color={colors.ink2} style={styles.amount}>
            {data ? `${litres(waterMl)} of ${litres(data.target.waterMl)} L` : ' '}
          </T>
        </View>
        <Step icon={Minus} label="Take back the last water" disabled={!ready || !last} onPress={undoWater} />
        <Ticks filled={data ? filledTicks(waterMl, data.target.waterMl, TICKS) : 0} />
        <Step icon={Plus} label={`Add ${GLASS_ML} ml of water`} disabled={!ready} onPress={() => addWater(GLASS_ML)} />
      </View>
    </>
  );
});

function Step({ icon: Icon, label, disabled, onPress }: { icon: LucideIcon; label: string; disabled: boolean; onPress: () => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.step, { backgroundColor: surfaces.sunken, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Icon size={20} color={colors.ink} strokeWidth={2.2} />
    </Pressable>
  );
}

const marks = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => `M${(4 + (from + index) * 9.7).toFixed(1)} 6V30`).join('');

const Ticks = memo(function Ticks({ filled }: { filled: number }) {
  const { colors } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={96} height={36}>
        {filled < TICKS ? <Path d={marks(filled, TICKS)} stroke={colors.strong} strokeWidth={5} strokeLinecap="round" /> : null}
        {filled > 0 ? <Path d={marks(0, filled)} stroke={colors.primary} strokeWidth={5} strokeLinecap="round" /> : null}
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 88,
    marginHorizontal: SPACE.lg,
    paddingLeft: SPACE.xl,
    paddingRight: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sheet,
  },
  words: { flex: 1, gap: 1 },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '500' },
  amount: { fontSize: 14, lineHeight: 20 },
  step: { width: 48, height: 48, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
