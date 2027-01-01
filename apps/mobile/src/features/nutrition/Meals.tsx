/** The day's meals, one row each. A row opens to its foods, and + adds to it. */
import type { MealType } from '@progress-graph/core';
import { Apple, Coffee, Plus, Soup, Trash2, Utensils } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '../../components/Badge';
import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import type { ServerCalorieLog } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { FOOD } from '../../lib/nutritionView';
import { useTheme, useTint } from '../../lib/theme';
import { openLook, quietLook } from '../../lib/tint';
import { SPACE } from '../../lib/tokens';
import { MEAL_TYPES, macroLine } from './shared';

const ICONS: Record<MealType, LucideIcon> = { breakfast: Coffee, lunch: Soup, dinner: Utensils, snack: Apple };
const BADGE = 52;

export const Meals = memo(function Meals({
  logs,
  onAdd,
  onDelete,
}: {
  logs: readonly ServerCalorieLog[];
  onAdd: (meal: MealType) => void;
  onDelete: (log: ServerCalorieLog) => void;
}) {
  const { colors } = useTheme();
  const tint = useTint(FOOD);
  const [open, setOpen] = useState<MealType | null>(null);
  return (
    <TonalGroup>
      {MEAL_TYPES.map(({ value, title }) => {
        const foods = logs.filter((log) => log.mealType === value);
        const filled = foods.length > 0;
        const expanded = filled && open === value;
        const calories = formatNumber(foods.reduce((sum, log) => sum + log.calories, 0));
        const Icon = ICONS[value];
        const look = filled ? openLook(tint, colors) : { ...quietLook(colors), ink: colors.ink2 };
        return (
          <View key={value}>
            <View style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${title}, ${filled ? `${calories} calories` : 'nothing yet'}`}
                accessibilityHint={filled ? undefined : 'Adds food'}
                accessibilityState={filled ? { expanded } : undefined}
                onPress={() => {
                  haptics.select();
                  if (filled) setOpen(expanded ? null : value);
                  else onAdd(value);
                }}
                style={({ pressed }) => [styles.meal, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Badge shape="clover" size={BADGE} {...look} icon={(ink) => <Icon size={25} color={ink} strokeWidth={1.9} />} />
                <View style={styles.words}>
                  <T numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.name}>
                    {title}
                  </T>
                  <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>
                    {filled ? foods.map((log) => log.name).join(', ') : 'Nothing yet'}
                  </T>
                </View>
                {filled ? (
                  <T maxFontSizeMultiplier={1.3} style={styles.total}>
                    {calories}
                  </T>
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add to ${title}`}
                onPress={() => onAdd(value)}
                style={({ pressed }) => [styles.button, { opacity: pressed ? 0.5 : 1 }]}
              >
                <Plus size={26} color={tint.tone} strokeWidth={2.6} />
              </Pressable>
            </View>
            {expanded ? (
              <View style={styles.foods}>
                {foods.map((log) => (
                  <View key={log.id} style={styles.food}>
                    <View style={styles.words}>
                      <T maxFontSizeMultiplier={1.3} style={styles.foodName}>
                        {log.name}
                      </T>
                      <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.line}>
                        {[log.servingLabel, macroLine(log)].filter(Boolean).join(' · ')}
                      </T>
                    </View>
                    <T maxFontSizeMultiplier={1.3} style={styles.calories}>
                      {formatNumber(log.calories)}
                    </T>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${log.name}`}
                      onPress={() => onDelete(log)}
                      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.5 : 1 }]}
                    >
                      <Trash2 size={20} color={colors.ink2} strokeWidth={1.8} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </TonalGroup>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 74, paddingRight: SPACE.sm },
  meal: { flex: 1, minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: SPACE.md, paddingRight: SPACE.sm, paddingVertical: 11 },
  words: { flex: 1, gap: 1 },
  name: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
  total: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  foods: { paddingLeft: SPACE.md + BADGE + 14, paddingRight: SPACE.sm, paddingBottom: SPACE.sm },
  food: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: SPACE.xs },
  foodName: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
  line: { fontSize: 13, lineHeight: 18 },
  calories: { fontSize: 16, lineHeight: 21, fontWeight: '700' },
});
