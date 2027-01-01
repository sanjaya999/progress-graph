/** Nutrition: the day's food against its goal, what was eaten before in one tap, the meals, water and weight. */
import type { MealType } from '@progress-graph/core';
import { Redirect } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { CalendarModal } from '../../src/components/CalendarModal';
import { PageHeader } from '../../src/components/PageHeader';
import { Button, ErrorBanner, Loading, ProgressBar, Row, Section, T } from '../../src/components/ui';
import { Cover } from '../../src/features/nutrition/Cover';
import { EatAgain } from '../../src/features/nutrition/EatAgain';
import { FoodPicker } from '../../src/features/nutrition/FoodPicker';
import { MaintenanceCard } from '../../src/features/nutrition/MaintenanceCard';
import { Meals } from '../../src/features/nutrition/Meals';
import { SavedMeals } from '../../src/features/nutrition/SavedMeals';
import { kcal, mealTypeForNow, withEntries } from '../../src/features/nutrition/shared';
import { Tanks } from '../../src/features/nutrition/Tanks';
import { TargetsEditor } from '../../src/features/nutrition/TargetsEditor';
import { useStarterFavorites } from '../../src/features/nutrition/useStarterFavorites';
import { useTrend, useWeekCalories } from '../../src/features/nutrition/useTrend';
import { useWater } from '../../src/features/nutrition/useWater';
import { useWeights } from '../../src/features/nutrition/useWeights';
import { WaterSheet } from '../../src/features/nutrition/WaterSheet';
import { WeighIn } from '../../src/features/nutrition/WeighIn';
import { WeightCard } from '../../src/features/nutrition/WeightCard';
import { syncAutoGoals } from '../../src/features/syncAutoGoals';
import { BarFade } from '../../src/features/today/BarFade';
import { api, errorMessage } from '../../src/lib/api';
import type { ServerCalorieLog, ServerFood, ServerWeightLog } from '../../src/lib/api';
import { formatNumber } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { FOOD, addCalories, weekOf } from '../../src/lib/nutritionView';
import { usePreferences } from '../../src/lib/preferences';
import { STORAGE_KEYS } from '../../src/lib/storage';
import { outbox } from '../../src/lib/sync';
import { useTheme, useTint } from '../../src/lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../src/lib/tokens';
import { useAccountValue } from '../../src/lib/useAccountValue';
import { QUICK_WATER_ML, waterLabel } from '../../src/lib/water';
import { withWeighIn } from '../../src/lib/weighIns';
import { parseWeightGoal } from '../../src/lib/weightGoal';
import { scheduleWidgetRefresh } from '../../src/widgets/refreshWidgets';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;

type SheetState = { kind: 'food' | 'meals'; meal: MealType } | { kind: 'targets' | 'water' } | null;

export default function NutritionTab() {
  const { preferences } = usePreferences();
  // Reachable by a deep link or an old reminder even while switched off.
  return preferences.nutritionEnabled ? <Nutrition /> : <Redirect href="/" />;
}

function Nutrition() {
  const today = useToday();
  const { colors, surfaces } = useTheme();
  const tint = useTint(FOOD);
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  // Null follows today, so the screen rolls over at midnight.
  const [chosen, setChosen] = useState<string | null>(null);
  const dateKey = chosen ?? today;
  const [picking, setPicking] = useState(false);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [maintenanceTick, setMaintenanceTick] = useState(0);
  const [weightGoal, setWeightGoal] = useAccountValue(STORAGE_KEYS.weightGoal, parseWeightGoal);

  const chooseDate = useCallback((next: string) => setChosen(next >= today ? null : next), [today]);
  const pickDate = useCallback(() => setPicking(true), []);
  const editTargets = useCallback(() => setSheet({ kind: 'targets' }), []);
  const addFood = useCallback((meal: MealType) => setSheet({ kind: 'food', meal }), []);

  // Another date keeps this one's layout up, dimmed and inert, until its data arrives.
  const day = useResource(`nutrition:${dateKey}`, () => api.nutrition.day(dateKey), { keepPrevious: true });
  const data = day.data;
  const { last: lastWater, addWater, undoWater } = useWater(day, dateKey);
  // Cached, so logging from the catalog works offline.
  const catalog = useResource('nutrition-foods', () => api.nutrition.foods());
  const meals = useResource('nutrition-meals', () => api.nutrition.meals());
  const starters = useStarterFavorites();
  const isFavorite = (food: ServerFood) => (food.isCustom ? food.isFavorite : starters.favorites.has(food.id));

  const trend = useTrend(today);
  const weights = useWeights();
  const trendDays = trend.data?.nutritionTrend;
  const caloriesOn = useWeekCalories(dateKey, today, trendDays);
  // A day that still loads already shows the total the trend knows.
  const loaded = data && !day.placeholder ? data : undefined;
  const eaten = loaded?.summary.calories ?? caloriesOn(dateKey);
  const goal = data?.target.calories ?? trendDays?.at(-1)?.calorieTarget;
  const week = weekOf(dateKey, today, goal ?? 0, (key) => (key === dateKey ? eaten : caloriesOn(key)));
  /** The week and the graph keep up with food added and deleted here, also offline. */
  const count = (logs: readonly ServerCalorieLog[], sign: 1 | -1) =>
    trend.mutate((current) => ({
      ...current,
      nutritionTrend: logs.reduce((days, log) => addCalories(days, log.dateKey, sign * log.calories), current.nutritionTrend),
    }));

  /** After the server itself changed something, past the outbox. */
  const changed = () => {
    void syncAutoGoals();
    void day.reload();
    void trend.reload();
    setMaintenanceTick((n) => n + 1);
    scheduleWidgetRefresh();
  };

  const refresh = async () => {
    setMaintenanceTick((n) => n + 1);
    void trend.reload();
    void weights.reload();
    void catalog.reload();
    void meals.reload();
    await day.refresh();
  };

  // The server's copy of the day before can arrive when another day is already on the screen.
  const shownDay = useRef(dateKey);
  shownDay.current = dateKey;
  const ofShown = (logs: readonly ServerCalorieLog[]) => logs.filter((log) => log.dateKey === shownDay.current);
  const added = (logs: readonly ServerCalorieLog[]) => {
    const fresh = logs.filter((log) => !data?.logs.some((other) => other.id === log.id));
    day.mutate((current) => withEntries(current, { logs: [...current.logs, ...ofShown(fresh)] }));
    count(fresh, 1);
  };
  const removed = (logs: readonly ServerCalorieLog[]) => {
    day.mutate((current) => withEntries(current, { logs: current.logs.filter((entry) => !logs.some((log) => log.id === entry.id)) }));
    count(logs, -1);
  };

  // Gone from the screen at once; the outbox deletes it on the server, or cancels
  // an add that never left the device.
  const deleteLog = async (log: ServerCalorieLog) => {
    removed([log]);
    try {
      await outbox.enqueue({ kind: 'nutrition.remove', id: log.id, dateKey: log.dateKey, name: log.name });
    } catch (error) {
      day.mutate((current) => withEntries(current, { logs: [...current.logs, ...ofShown([log])] }));
      count([log], 1);
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  const removeLog = (log: ServerCalorieLog) =>
    Alert.alert(`Delete ${log.name}?`, kcal(log.calories), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteLog(log) },
    ]);

  const weighed = (key: string, entry: ServerWeightLog | null) => {
    day.mutate((current) => ({ ...current, weightLog: entry }));
    weights.mutate((series) => withWeighIn(series, key, entry?.weightKg ?? null));
  };

  const dimmed = { opacity: day.placeholder ? 0.5 : 1 };
  const inert = day.placeholder ? 'none' : 'auto';
  return (
    <>
      <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: barSpace + ABOVE_BAR }}
            refreshControl={
              <RefreshControl refreshing={day.refreshing} onRefresh={refresh} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />
            }
          >
            <PageHeader title="Nutrition" />
            <Cover
              dateKey={dateKey}
              today={today}
              eaten={eaten}
              goal={goal}
              week={week}
              onPickDate={pickDate}
              onTargets={data ? editTargets : undefined}
              onDay={chooseDate}
            />
            {data ? (
              <View style={dimmed}>
                <Tanks eaten={data.summary} goal={data.target} />
              </View>
            ) : null}
            <ErrorBanner message={day.error} onRetry={day.reload} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add food"
              onPress={() => addFood(mealTypeForNow())}
              style={({ pressed }) => [styles.add, { backgroundColor: tint.tone, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
            >
              <Plus size={26} color={tint.onTone} strokeWidth={2.6} />
              <T maxFontSizeMultiplier={1.3} color={tint.onTone} style={styles.addName}>
                Add food
              </T>
            </Pressable>
            <WeighIn
              dateKey={dateKey}
              today={today}
              // Unknown until this date loads, so the previous date's weigh-in is never edited or removed.
              entry={loaded?.weightLog}
              series={weights.data ?? []}
              onChange={weighed}
            />

            {!data ? (
              day.error ? null : (
                <Loading />
              )
            ) : (
              <View pointerEvents={inert} style={dimmed}>
                <Heading>Eat again</Heading>
                <EatAgain
                  dateKey={dateKey}
                  today={today}
                  day={data}
                  foods={catalog.data?.foods}
                  isFavorite={isFavorite}
                  meals={meals.data?.meals}
                  onAdded={added}
                  onLost={removed}
                  onCopied={changed}
                  onSaved={() => setSheet({ kind: 'meals', meal: mealTypeForNow() })}
                />
                <Heading>Meals</Heading>
                <Meals key={dateKey} logs={data.logs} onAdd={addFood} onDelete={removeLog} />

                <Section
                  title="Water"
                  action={<T variant="label">{`${formatNumber(data.summary.waterMl)} / ${formatNumber(data.target.waterMl)} ml`}</T>}
                >
                  <View style={{ paddingHorizontal: GUTTER, gap: 12 }}>
                    <ProgressBar height={10} percent={data.summary.waterPercent} />
                    <Row style={{ gap: 8 }}>
                      {QUICK_WATER_ML.map((amountMl) => (
                        <Button
                          key={amountMl}
                          style={{ flex: 1, paddingHorizontal: 0 }}
                          variant="secondary"
                          label={`+${amountMl} ml`}
                          onPress={() => addWater(amountMl)}
                        />
                      ))}
                      <Button style={{ flex: 1, paddingHorizontal: 0 }} variant="secondary" label="Custom" onPress={() => setSheet({ kind: 'water' })} />
                    </Row>
                    <Button
                      small
                      variant="ghost"
                      label={lastWater ? `Undo ${waterLabel(lastWater.amountMl)}` : 'Nothing to undo'}
                      disabled={!lastWater}
                      onPress={undoWater}
                    />
                  </View>
                </Section>
                <MaintenanceCard
                  today={today}
                  target={day.placeholder ? undefined : data.target}
                  goal={weightGoal ?? null}
                  refreshSignal={maintenanceTick}
                  onTargetSaved={changed}
                />
              </View>
            )}
            <WeightCard
              dateKey={dateKey}
              entry={loaded?.weightLog}
              goal={weightGoal}
              onSaveGoal={setWeightGoal}
              onSaved={(entry) => weighed(dateKey, entry)}
              onChanged={changed}
            />
          </ScrollView>
        </KeyboardAvoidingView>
        <BarFade height={barSpace + ABOVE_BAR} />
      </View>

      {picking ? (
        <CalendarModal selected={dateKey} today={today} onSelect={chooseDate} onClose={() => setPicking(false)} />
      ) : null}
      {sheet?.kind === 'food' ? (
        <FoodPicker
          dateKey={dateKey}
          initialMeal={sheet.meal}
          catalog={catalog}
          starters={starters}
          onClose={() => setSheet(null)}
          onLogged={(log) => added([log])}
        />
      ) : null}
      {sheet?.kind === 'meals' ? (
        <SavedMeals
          dateKey={dateKey}
          initialMeal={sheet.meal}
          onClose={() => {
            setSheet(null);
            // One may have been made or deleted there.
            void meals.reload();
          }}
          onLogged={changed}
        />
      ) : null}
      <WaterSheet
        visible={sheet?.kind === 'water'}
        onAdd={(amountMl) => {
          setSheet(null);
          void addWater(amountMl);
        }}
        onClose={() => setSheet(null)}
      />
      {sheet?.kind === 'targets' && data ? (
        <TargetsEditor target={data.target} onClose={() => setSheet(null)} onSaved={changed} />
      ) : null}
    </>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
      {children}
    </T>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  add: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
    borderRadius: RADIUS.sheet,
  },
  addName: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2, paddingHorizontal: GUTTER, paddingTop: 26, paddingBottom: SPACE.md },
});
