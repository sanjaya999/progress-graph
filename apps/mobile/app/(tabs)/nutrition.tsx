import { addDays } from '@progress-graph/core';
import type { MealType } from '@progress-graph/core';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react-native';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { CalendarModal } from '../../src/components/CalendarModal';
import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  ErrorBanner,
  IconButton,
  Loading,
  Pill,
  ProgressBar,
  Row,
  Section,
  Sheet,
  T,
} from '../../src/components/ui';
import { FoodPicker } from '../../src/features/nutrition/FoodPicker';
import { MaintenanceCard } from '../../src/features/nutrition/MaintenanceCard';
import { MEAL_TYPES, kcal, macroLine, mealTypeForNow, withEntries } from '../../src/features/nutrition/shared';
import { TargetsEditor } from '../../src/features/nutrition/TargetsEditor';
import { WaterSheet } from '../../src/features/nutrition/WaterSheet';
import { WeightCard } from '../../src/features/nutrition/WeightCard';
import { syncAutoGoals } from '../../src/features/syncAutoGoals';
import { api, errorMessage } from '../../src/lib/api';
import type { NutritionDay, ServerCalorieLog, ServerWaterLog } from '../../src/lib/api';
import { formatNumber, longDate, longDateLabel } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { STORAGE_KEYS } from '../../src/lib/storage';
import { outbox } from '../../src/lib/sync';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';
import { useAccountValue } from '../../src/lib/useAccountValue';
import { generateUuid } from '../../src/lib/uuid';
import { QUICK_WATER_ML, waterLabel } from '../../src/lib/water';
import { parseWeightGoal } from '../../src/lib/weightGoal';
import { scheduleWidgetRefresh } from '../../src/widgets/refreshWidgets';

type SheetState = { kind: 'food'; meal: MealType } | { kind: 'calories' | 'targets' } | { kind: 'water' } | null;

export default function NutritionTab() {
  const { preferences } = usePreferences();
  // Reachable by a deep link or an old reminder even while switched off.
  return preferences.nutritionEnabled ? <Nutrition /> : <Redirect href="/" />;
}

function Nutrition() {
  const today = useToday();
  const { colors } = useTheme();
  // Null follows today, so the screen rolls over at midnight.
  const [chosen, setChosen] = useState<string | null>(null);
  const dateKey = chosen ?? today;
  const [picking, setPicking] = useState(false);
  const chooseDate = (next: string) => setChosen(next >= today ? null : next);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [copying, setCopying] = useState(false);
  const [maintenanceTick, setMaintenanceTick] = useState(0);
  const [weightGoal, setWeightGoal] = useAccountValue(STORAGE_KEYS.weightGoal, parseWeightGoal);

  // Another date keeps this one's layout up, dimmed and inert, until its data arrives.
  const day = useResource(`nutrition:${dateKey}`, () => api.nutrition.day(dateKey), { keepPrevious: true });
  const data = day.data;

  const shiftDate = (days: number) => {
    haptics.select();
    chooseDate(addDays(dateKey, days));
  };

  const changed = () => {
    void syncAutoGoals();
    day.reload();
    setMaintenanceTick((n) => n + 1);
    scheduleWidgetRefresh();
  };

  const refresh = async () => {
    setMaintenanceTick((n) => n + 1);
    await day.refresh();
  };

  const withoutWater = (id: string) => (current: NutritionDay) =>
    withEntries(current, { waterLogs: current.waterLogs.filter((w) => w.id !== id) });
  const withWater = (log: ServerWaterLog) => (current: NutritionDay) =>
    withEntries(current, { waterLogs: [...current.waterLogs.filter((w) => w.id !== log.id), log] });

  // Both directions update the screen first and leave the server to the outbox, which
  // sends them in order and cancels an add that an undo catches before it was sent.
  const addWater = async (amountMl: number) => {
    haptics.tap();
    const log: ServerWaterLog = { id: generateUuid(), dateKey, amountMl };
    day.mutate(withWater(log));
    try {
      await outbox.enqueue({ kind: 'water.add', ...log });
    } catch (error) {
      // Not stored, so it must not look saved.
      day.mutate(withoutWater(log.id));
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  const undoWater = async () => {
    const last = data?.waterLogs.at(-1);
    if (!last) return;
    haptics.tap();
    day.mutate(withoutWater(last.id));
    try {
      await outbox.enqueue({ kind: 'water.remove', id: last.id, dateKey: last.dateKey, amountMl: last.amountMl });
    } catch (error) {
      day.mutate(withWater(last));
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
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
    try {
      await outbox.enqueue({ kind: 'nutrition.remove', id: log.id, dateKey: log.dateKey, name: log.name });
    } catch (error) {
      day.mutate((current) => withEntries(current, { logs: [...withoutLog(log.id)(current).logs, log] }));
      haptics.error();
      toast(errorMessage(error), { alert: true });
    }
  };

  const removeLog = (log: ServerCalorieLog) =>
    Alert.alert(`Delete ${log.name}?`, kcal(log.calories), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteLog(log) },
    ]);

  const over = (data?.summary.surplusCalories ?? 0) > 0;
  const lastWater = data?.waterLogs.at(-1);

  return (
    <>
      <Screen title="Nutrition" refreshing={day.refreshing} onRefresh={refresh}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 8 }}>
          <IconButton icon={ChevronLeft} label="Previous day" size={38} onPress={() => shiftDate(-1)} />
          <Row style={{ gap: 8 }}>
            <Pill
              label={dateKey === today ? `Today · ${longDate(dateKey)}` : longDateLabel(dateKey, today)}
              selected={dateKey === today}
              leading={(ink) => <Calendar size={14} color={ink} strokeWidth={2} />}
              onPress={() => setPicking(true)}
            />
            {dateKey === today ? null : <Pill label="Today" selected={false} onPress={() => setChosen(null)} />}
          </Row>
          <IconButton
            icon={ChevronRight}
            label="Next day"
            size={38}
            color={dateKey === today ? colors.strong : colors.ink}
            onPress={() => {
              if (dateKey < today) shiftDate(1);
            }}
          />
        </Row>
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
            <Pressable
              accessibilityRole="button"
              accessibilityHint="View macros and edit targets"
              onPress={() => setSheet({ kind: 'calories' })}
              android_ripple={{ color: colors.hairline }}
              style={{ paddingHorizontal: GUTTER, paddingVertical: 12, gap: 10 }}
            >
              <Row style={{ justifyContent: 'space-between' }}>
                <T variant="label">{over ? 'Over target' : 'Remaining'}</T>
                <ChevronRight size={20} color={colors.ink2} />
              </Row>
              <Row style={{ alignItems: 'baseline', gap: 6 }}>
                <T variant="hero" color={over ? colors.miss : undefined}>
                  {formatNumber(over ? data.summary.surplusCalories : data.summary.remainingCalories)}
                </T>
                <T variant="heading" muted>kcal</T>
              </Row>
              <ProgressBar
                height={10}
                percent={(data.summary.calories * 100) / data.target.calories}
                color={over ? colors.miss : undefined}
              />
              <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <T variant="label">{`${formatNumber(data.summary.calories)} / ${formatNumber(data.target.calories)} kcal`}</T>
                <T variant="label">{`Protein ${formatNumber(data.summary.protein)} / ${formatNumber(data.target.protein)} g`}</T>
              </Row>
            </Pressable>
            <View style={{ paddingHorizontal: GUTTER, paddingVertical: 12, gap: 8 }}>
              <Button icon={Plus} label="Log food" onPress={() => setSheet({ kind: 'food', meal: mealTypeForNow() })} />
              {!data.logs.length ? <T variant="label" style={{ textAlign: 'center' }}>No food logged for this day.</T> : null}
            </View>
            <Divider />
            <View style={{ paddingHorizontal: GUTTER, paddingVertical: 12, gap: 8 }}>
              <Row style={{ gap: 8, flexWrap: 'wrap', minHeight: 36 }}>
                <T variant="strong">Water</T>
                <T variant="label" style={{ flexGrow: 1 }}>
                  {`${formatNumber(data.summary.waterMl)} / ${formatNumber(data.target.waterMl)} ml`}
                </T>
                {lastWater ? (
                  <IconButton plain icon={Undo2} size={36} label={`Undo ${waterLabel(lastWater.amountMl)}`} onPress={undoWater} />
                ) : null}
              </Row>
              <Row style={{ gap: 8, flexWrap: 'wrap' }}>
                {QUICK_WATER_ML.map((amountMl) => (
                  <Button
                    key={amountMl}
                    small
                    style={{ flexGrow: 1, paddingHorizontal: 6 }}
                    variant="secondary"
                    label={`+${amountMl} ml`}
                    onPress={() => addWater(amountMl)}
                  />
                ))}
                <Button
                  small
                  style={{ flexGrow: 1, paddingHorizontal: 6 }}
                  variant="secondary"
                  label="Custom"
                  onPress={() => setSheet({ kind: 'water' })}
                />
              </Row>
            </View>
            <Divider />
            {MEAL_TYPES.map((group) => {
              const logs = data.logs.filter((log) => log.mealType === group.value);
              if (!logs.length) return null;
              const total = logs.reduce((sum, log) => sum + log.calories, 0);
              return (
                <Section
                  key={group.value}
                  title={group.title}
                  action={
                    <Row style={{ gap: 10 }}>
                      <T variant="label">{kcal(total)}</T>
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
                  {logs.map((log) => (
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
                  ))}
                </Section>
              );
            })}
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
        <MaintenanceCard
          today={today}
          target={day.placeholder ? undefined : data?.target}
          goal={weightGoal ?? null}
          refreshSignal={maintenanceTick}
          onTargetSaved={changed}
        />
      </Screen>

      {picking ? (
        <CalendarModal selected={dateKey} today={today} onSelect={chooseDate} onClose={() => setPicking(false)} />
      ) : null}
      {sheet?.kind === 'food' ? (
        <FoodPicker
          dateKey={dateKey}
          initialMeal={sheet.meal}
          onMealsLogged={changed}
          onCopyYesterday={copyYesterday}
          copying={copying}
          onClose={() => setSheet(null)}
          onLogged={(log) => day.mutate((current) => withEntries(current, { logs: [...current.logs, log] }))}
        />
      ) : null}
      {data && (sheet?.kind === 'calories' || sheet?.kind === 'targets') ? (
        <Sheet visible title="Calories and macros" onClose={() => setSheet(null)}>
          <T variant="strong">{`${formatNumber(data.summary.calories)} of ${formatNumber(data.target.calories)} kcal`}</T>
          <View style={{ gap: 14, paddingTop: 10 }}>
            {(
              [
                ['Protein', data.summary.protein, data.target.protein],
                ['Carbs', data.summary.carbs, data.target.carbs],
                ['Fat', data.summary.fat, data.target.fat],
              ] as const
            ).map(([label, eaten, goal]) => {
              const exceeded = eaten > goal;
              return (
                <View key={label} style={{ gap: 6 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T variant="strong">{label}</T>
                    <T variant="label" color={exceeded ? colors.miss : undefined}>
                      {`${formatNumber(eaten)} / ${formatNumber(goal)} g · ${formatNumber(Math.abs(goal - eaten))} g ${
                        exceeded ? 'over' : 'left'
                      }`}
                    </T>
                  </Row>
                  <ProgressBar
                    percent={goal > 0 ? (eaten * 100) / goal : eaten > 0 ? 100 : 0}
                    color={exceeded ? colors.miss : undefined}
                  />
                </View>
              );
            })}
          </View>
          <Button icon={SlidersHorizontal} label="Edit targets" onPress={() => setSheet({ kind: 'targets' })} />
          {sheet.kind === 'targets' ? (
            <TargetsEditor target={data.target} onClose={() => setSheet({ kind: 'calories' })} onSaved={changed} />
          ) : null}
        </Sheet>
      ) : null}
      <WaterSheet
        visible={sheet?.kind === 'water'}
        onAdd={(amountMl) => {
          setSheet(null);
          void addWater(amountMl);
        }}
        onClose={() => setSheet(null)}
      />
    </>
  );
}
