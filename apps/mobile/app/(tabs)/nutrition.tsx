import type { MealType } from '@progress-graph/core';
import { BookmarkPlus, Copy, Plus, Trash2, Undo2 } from 'lucide-react-native';
import { Redirect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { CalendarModal } from '../../src/components/CalendarModal';
import { PageHeader } from '../../src/components/PageHeader';
import {
  Button,
  Divider,
  ErrorBanner,
  IconButton,
  Loading,
  ProgressBar,
  Row,
  Section,
  T,
} from '../../src/components/ui';
import { Cover } from '../../src/features/nutrition/Cover';
import { FoodPicker } from '../../src/features/nutrition/FoodPicker';
import { MaintenanceCard } from '../../src/features/nutrition/MaintenanceCard';
import { SavedMeals } from '../../src/features/nutrition/SavedMeals';
import { MEAL_TYPES, kcal, macroLine, mealTypeForNow, withEntries } from '../../src/features/nutrition/shared';
import { Tanks } from '../../src/features/nutrition/Tanks';
import { TargetsEditor } from '../../src/features/nutrition/TargetsEditor';
import { useTrend, useWeekCalories } from '../../src/features/nutrition/useTrend';
import { useWater } from '../../src/features/nutrition/useWater';
import { WaterSheet } from '../../src/features/nutrition/WaterSheet';
import { WeightCard } from '../../src/features/nutrition/WeightCard';
import { BarFade } from '../../src/features/today/BarFade';
import { syncAutoGoals } from '../../src/features/syncAutoGoals';
import { api, errorMessage } from '../../src/lib/api';
import type { NutritionDay, ServerCalorieLog } from '../../src/lib/api';
import { formatNumber } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { addCalories, weekOf } from '../../src/lib/nutritionView';
import { usePreferences } from '../../src/lib/preferences';
import { STORAGE_KEYS } from '../../src/lib/storage';
import { outbox } from '../../src/lib/sync';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, SPACE } from '../../src/lib/tokens';
import { useAccountValue } from '../../src/lib/useAccountValue';
import { QUICK_WATER_ML, waterLabel } from '../../src/lib/water';
import { parseWeightGoal } from '../../src/lib/weightGoal';
import { scheduleWidgetRefresh } from '../../src/widgets/refreshWidgets';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;

type SheetState = { kind: 'food' | 'meals'; meal: MealType } | { kind: 'targets' } | { kind: 'water' } | null;

export default function NutritionTab() {
  const { preferences } = usePreferences();
  // Reachable by a deep link or an old reminder even while switched off.
  return preferences.nutritionEnabled ? <Nutrition /> : <Redirect href="/" />;
}

function Nutrition() {
  const today = useToday();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  // Null follows today, so the screen rolls over at midnight.
  const [chosen, setChosen] = useState<string | null>(null);
  const dateKey = chosen ?? today;
  const [picking, setPicking] = useState(false);
  const chooseDate = useCallback((next: string) => setChosen(next >= today ? null : next), [today]);
  const pickDate = useCallback(() => setPicking(true), []);
  const editTargets = useCallback(() => setSheet({ kind: 'targets' }), []);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [copying, setCopying] = useState(false);
  const [maintenanceTick, setMaintenanceTick] = useState(0);
  const [weightGoal, setWeightGoal] = useAccountValue(STORAGE_KEYS.weightGoal, parseWeightGoal);

  // Another date keeps this one's layout up, dimmed and inert, until its data arrives.
  const day = useResource(`nutrition:${dateKey}`, () => api.nutrition.day(dateKey), { keepPrevious: true });
  const data = day.data;
  const { last: lastWater, addWater, undoWater } = useWater(day, dateKey);

  const trend = useTrend(today);
  const trendDays = trend.data?.nutritionTrend;
  const caloriesOn = useWeekCalories(dateKey, today, trendDays);
  // A day that still loads already shows the total the trend knows.
  const loaded = data && !day.placeholder ? data : undefined;
  const eaten = loaded?.summary.calories ?? caloriesOn(dateKey);
  const goal = data?.target.calories ?? trendDays?.at(-1)?.calorieTarget;
  const week = weekOf(dateKey, today, goal ?? 0, (key) => (key === dateKey ? eaten : caloriesOn(key)));
  /** The week keeps up with food added and deleted here, also offline. */
  const count = (calories: number) => trend.mutate((current) => ({ ...current, nutritionTrend: addCalories(current.nutritionTrend, dateKey, calories) }));

  const changed = () => {
    void syncAutoGoals();
    day.reload();
    void trend.reload();
    setMaintenanceTick((n) => n + 1);
    scheduleWidgetRefresh();
  };

  const refresh = async () => {
    setMaintenanceTick((n) => n + 1);
    void trend.reload();
    await day.refresh();
  };

  const copyYesterday = async () => {
    setCopying(true);
    try {
      const { copiedCount } = await api.nutrition.copyYesterday(dateKey);
      haptics.success();
      toast(copiedCount ? `Copied ${copiedCount} ${copiedCount === 1 ? 'entry' : 'entries'}` : 'Nothing new to copy');
      changed();
    } catch (error) {
      toast(errorMessage(error), { alert: true });
    } finally {
      setCopying(false);
    }
  };

  const withoutLog = (id: string) => (current: NutritionDay) =>
    withEntries(current, { logs: current.logs.filter((entry) => entry.id !== id) });

  // Gone from the screen at once; the outbox deletes it on the server, or cancels
  // an add that never left the device.
  const deleteLog = async (log: ServerCalorieLog) => {
    day.mutate(withoutLog(log.id));
    count(-log.calories);
    try {
      await outbox.enqueue({ kind: 'nutrition.remove', id: log.id, dateKey: log.dateKey, name: log.name });
    } catch (error) {
      day.mutate((current) => withEntries(current, { logs: [...withoutLog(log.id)(current).logs, log] }));
      count(log.calories);
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  const removeLog = (log: ServerCalorieLog) =>
    Alert.alert(`Delete ${log.name}?`, kcal(log.calories), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteLog(log) },
    ]);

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
          <View style={{ opacity: day.placeholder ? 0.5 : 1 }}>
            <Tanks eaten={data.summary} goal={data.target} />
          </View>
        ) : null}
        <ErrorBanner message={day.error} onRetry={day.reload} />

        {!data ? (
          day.error ? null : (
            <Loading />
          )
        ) : (
          <View
            pointerEvents={day.placeholder ? 'none' : 'auto'}
            style={{ opacity: day.placeholder ? 0.5 : 1 }}
          >
            <View style={{ paddingHorizontal: GUTTER, paddingTop: 12 }}>
              <Button icon={Plus} label="Log food" onPress={() => setSheet({ kind: 'food', meal: mealTypeForNow() })} />
            </View>
            <Row style={{ flexWrap: 'wrap', gap: 8, paddingHorizontal: GUTTER, paddingVertical: 12 }}>
              <Button small variant="secondary" icon={Copy} label="Copy Yesterday" onPress={copyYesterday} loading={copying} />
              <Button
                small
                variant="secondary"
                icon={BookmarkPlus}
                label="Saved Meals"
                onPress={() => setSheet({ kind: 'meals', meal: mealTypeForNow() })}
              />
            </Row>

            <MaintenanceCard
              today={today}
              target={day.placeholder ? undefined : data.target}
              goal={weightGoal ?? null}
              refreshSignal={maintenanceTick}
              onTargetSaved={changed}
            />

            {MEAL_TYPES.map((group) => {
              const logs = data.logs.filter((log) => log.mealType === group.value);
              const total = logs.reduce((sum, log) => sum + log.calories, 0);
              return (
                <Section
                  key={group.value}
                  title={group.title}
                  action={
                    <Row style={{ gap: 10 }}>
                      <T variant="label">{logs.length ? kcal(total) : ''}</T>
                      <IconButton
                        icon={Plus}
                        size={36}
                        label={`Add to ${group.title}`}
                        onPress={() => setSheet({ kind: 'food', meal: group.value })}
                      />
                    </Row>
                  }
                >
                  <Divider />
                  {logs.length === 0 ? (
                    <T variant="label" style={{ paddingHorizontal: GUTTER, paddingTop: 12 }}>
                      Nothing logged
                    </T>
                  ) : (
                    logs.map((log) => (
                      <View key={log.id}>
                        <Row style={{ gap: 10, paddingLeft: GUTTER, paddingRight: 12, paddingVertical: 12 }}>
                          <View style={{ flex: 1 }}>
                            <T variant="strong">{log.name}</T>
                            <T variant="caption">{[log.servingLabel, macroLine(log)].filter(Boolean).join(' · ')}</T>
                          </View>
                          <T variant="strong">{formatNumber(log.calories)}</T>
                          <IconButton plain icon={Trash2} size={32} color={colors.ink2} label={`Delete ${log.name}`} onPress={() => removeLog(log)} />
                        </Row>
                        <Divider inset={GUTTER} />
                      </View>
                    ))
                  )}
                </Section>
              );
            })}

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
                  <Button
                    style={{ flex: 1, paddingHorizontal: 0 }}
                    variant="secondary"
                    label="Custom"
                    onPress={() => setSheet({ kind: 'water' })}
                  />
                </Row>
                {/* Always mounted at a fixed height, so logging water never moves the screen. */}
                <Button
                  small
                  variant="ghost"
                  icon={Undo2}
                  label={lastWater ? `Undo ${waterLabel(lastWater.amountMl)}` : 'Nothing to undo'}
                  disabled={!lastWater}
                  onPress={undoWater}
                />
              </View>
            </Section>
          </View>
        )}

        <WeightCard
          dateKey={dateKey}
          // Unknown until this date loads, so the previous date's weigh-in is never edited or removed.
          entry={day.placeholder ? undefined : data?.weightLog}
          goal={weightGoal}
          onSaveGoal={setWeightGoal}
          onSaved={(weightLog) => day.mutate((current) => ({ ...current, weightLog }))}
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
          onClose={() => setSheet(null)}
          onLogged={(log) => {
            day.mutate((current) => withEntries(current, { logs: [...current.logs, log] }));
            count(log.calories);
          }}
        />
      ) : null}
      {sheet?.kind === 'meals' ? (
        <SavedMeals dateKey={dateKey} initialMeal={sheet.meal} onClose={() => setSheet(null)} onLogged={changed} />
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
