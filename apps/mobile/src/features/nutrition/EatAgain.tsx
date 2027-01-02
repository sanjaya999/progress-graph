/** Food eaten before, one tap each: the whole day before, saved meals and favorites. */
import { addDays } from '@progress-graph/core';
import { Check, Plus } from 'lucide-react-native';
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { T } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import type { NutritionDay, ServerCalorieLog, ServerFood, ServerMeal } from '../../lib/api';
import { copyId, mealNamed, notYet, portionOf } from '../../lib/eatAgain';
import type { Portion } from '../../lib/eatAgain';
import { formatNumber } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { glide } from '../../lib/motion';
import { FOOD } from '../../lib/nutritionView';
import { SHAPES, SHAPE_BOX } from '../../lib/shapes';
import { getSyncStatus, outbox, savedLabel } from '../../lib/sync';
import { useTheme, useTint } from '../../lib/theme';
import { openLook } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { logForServings, mealTypeForNow } from './shared';

/** How long the tick stands, in which another tap adds nothing. */
const TICK_MS = 1300;
/** More favorites than this are quicker to find in Add food. */
const MOST_FAVORITES = 12;
const MARK = 46;

interface Again {
  id: string;
  name: string;
  calories: number;
  sub: string;
  /** All of it is on this day already. */
  done?: boolean;
  add: () => Promise<void>;
}

const caloriesOf = (logs: ReadonlyArray<{ calories: number }>) => logs.reduce((sum, log) => sum + log.calories, 0);
const foodsText = (count: number) => `${count} ${count === 1 ? 'food' : 'foods'}`;

export const EatAgain = memo(function EatAgain({
  dateKey,
  today,
  day,
  foods,
  isFavorite,
  meals,
  onAdded,
  onLost,
  onCopied,
  onSaved,
}: {
  dateKey: string;
  today: string;
  day: NutritionDay;
  foods: readonly ServerFood[] | undefined;
  isFavorite: (food: ServerFood) => boolean;
  meals: readonly ServerMeal[] | undefined;
  /** Receives the entries as they will be once synced. */
  onAdded: (logs: readonly ServerCalorieLog[]) => void;
  /** Entries that could not be stored after all. */
  onLost: (logs: readonly ServerCalorieLog[]) => void;
  /** After the server itself copied the day before. */
  onCopied: () => void;
  /** Opens the saved meals. */
  onSaved: () => void;
}) {
  const tint = useTint(FOOD);
  const before = useResource(`nutrition:${addDays(dateKey, -1)}`, () => api.nutrition.day(addDays(dateKey, -1)));
  const eaten = before.data?.logs ?? [];
  const missing = notYet(eaten, day.logs, dateKey);

  /** On the screen at once, then stored on the device one by one and sent from there, so a lost answer never adds one twice. */
  const log = async (portions: ReadonlyArray<Portion & Pick<ServerCalorieLog, 'id' | 'mealType'>>) => {
    const entries = portions.map(({ id, mealType, name, servingLabel, foodItemId, calories, protein, carbs, fat }) => ({
      id, dateKey, mealType, name, calories, protein, carbs, fat,
      ...(servingLabel ? { servingLabel } : {}),
      // The server refuses the id of a food that was deleted since.
      ...(foodItemId && foods?.some((food) => food.id === foodItemId) ? { foodItemId } : {}),
    }));
    onAdded(entries);
    for (const [index, entry] of entries.entries()) {
      try {
        await outbox.enqueue({ kind: 'nutrition.add', ...entry });
      } catch (error) {
        onLost(entries.slice(index));
        throw error;
      }
    }
  };

  const copyHere = async () => {
    await log(missing.map((entry) => ({ ...entry, id: copyId(entry.id, dateKey) })));
    toast(savedLabel(`Added ${foodsText(missing.length)}`));
  };
  const copyBefore = async () => {
    // The server cannot copy what still waits here.
    if (getSyncStatus().offline || outbox.hasUnsentWrites()) return copyHere();
    try {
      const { logs, copiedCount } = await api.nutrition.copyYesterday(dateKey);
      onAdded(logs);
      toast(copiedCount ? `Added ${foodsText(copiedCount)}` : 'Nothing new to add');
      onCopied();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 0) throw error;
      // The same ids as the server gives, so also an answer that got lost doubles nothing.
      await copyHere();
    }
  };

  const favorites = (foods ?? []).filter(isFavorite).sort((a, b) => a.name.localeCompare(b.name)).slice(0, MOST_FAVORITES);
  const list: Again[] = [
    ...(eaten.length
      ? [{
          id: 'before',
          name: dateKey === today ? 'Same as yesterday' : 'Same as the day before',
          calories: caloriesOf(eaten),
          sub: foodsText(eaten.length),
          done: missing.length === 0,
          add: copyBefore,
        }]
      : []),
    ...(meals ?? []).map((meal): Again => ({
      id: meal.id,
      name: meal.name,
      calories: caloriesOf(meal.items.map(portionOf)),
      sub: foodsText(meal.items.length),
      add: async () => {
        const mealType = mealNamed(meal.name, mealTypeForNow());
        await log(meal.items.map((item) => ({ ...portionOf(item), id: generateUuid(), mealType })));
        toast(savedLabel(`${meal.name} added to ${mealType}`));
      },
    })),
    ...favorites.map((food): Again => ({
      id: food.id,
      name: food.name,
      calories: food.calories,
      sub: food.servingLabel,
      add: async () => {
        const mealType = mealTypeForNow();
        await log([{ ...logForServings(food, 1, dateKey, mealType), id: generateUuid() }]);
        toast(savedLabel(`${food.name} added to ${mealType}`));
      },
    })),
  ];

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
      {list.map((again) => (
        <Card key={`${again.id}:${dateKey}`} again={again} />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Saved meals"
        onPress={onSaved}
        style={({ pressed }) => [styles.saved, { backgroundColor: tint.stage, opacity: pressed ? 0.6 : 1 }]}
      >
        <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.savedName}>
          Saved meals
        </T>
      </Pressable>
    </ScrollView>
  );
});

function Card({ again: { name, calories, sub, done = false, add } }: { again: Again }) {
  const { colors, surfaces } = useTheme();
  const tint = useTint(FOOD);
  const [ticked, setTicked] = useState(false);
  // Read at once by a second tap, before the first has drawn anything.
  const busy = useRef(false);
  const clear = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(clear.current), []);

  const press = async () => {
    if (busy.current || done) return;
    busy.current = true;
    setTicked(true);
    haptics.success();
    const begun = Date.now();
    let shown = TICK_MS;
    try {
      await add();
    } catch (error) {
      shown = 0;
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
    clear.current = setTimeout(() => {
      busy.current = false;
      setTicked(false);
    }, Math.max(0, shown - (Date.now() - begun)));
  };

  const on = ticked || done;
  const open = openLook(tint, colors);
  const Icon = on ? Check : Plus;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${done ? 'Added' : 'Add'} ${name}, ${formatNumber(calories)} calories, ${sub}`}
      accessibilityState={{ disabled: done }}
      onPress={() => void press()}
      style={({ pressed }) => [styles.card, { backgroundColor: surfaces.card, opacity: pressed && !on ? 0.6 : 1 }]}
    >
      <T numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.name}>
        {name}
      </T>
      <View style={styles.foot}>
        <T maxFontSizeMultiplier={1.2} style={styles.calories}>
          {formatNumber(calories)}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.sub}>
          {sub}
        </T>
      </View>
      <View style={styles.mark}>
        <Turning on={on} fill={on ? tint.tone : open.fill} />
        <Icon size={26} color={on ? tint.onTone : open.ink} strokeWidth={on ? 3 : 2.6} />
      </View>
    </Pressable>
  );
}

/** The mark's shape, which turns a little as it becomes complete. */
function Turning({ on, fill }: { on: boolean; fill: string }) {
  const [turned] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => glide(turned, on ? 1 : 0), [turned, on]);
  const rotate = turned.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '60deg'] });
  return (
    <Animated.View style={[styles.shape, { transform: [{ rotate }] }]}>
      <Svg width={MARK} height={MARK} viewBox={SHAPE_BOX}>
        <Path d={SHAPES[on ? 'sun' : 'clover']} fill={fill} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { gap: SPACE.sm, paddingHorizontal: SPACE.lg },
  card: { width: 164, minHeight: 128, paddingHorizontal: SPACE.lg, paddingVertical: 14, borderRadius: RADIUS.sheet, justifyContent: 'space-between' },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '500' },
  foot: { paddingRight: MARK - 2 },
  calories: { fontSize: 20, lineHeight: 24, fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 18 },
  mark: { position: 'absolute', right: 10, bottom: 12, width: MARK, height: MARK, alignItems: 'center', justifyContent: 'center' },
  shape: { position: 'absolute', left: 0, top: 0 },
  saved: { width: 104, minHeight: 128, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  savedName: { fontSize: 15, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
});
