import { addDays, displayWeight, toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { DetailRow } from '../../components/DetailRow';
import { LineChart } from '../../components/charts';
import { Button, ErrorBanner, Field, Pill, ProgressBar, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerWeightLog } from '../../lib/api';
import { formatAmount, longDate, parsePositive, shortDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { usePreferences } from '../../lib/preferences';
import { outbox, savedLabel } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { GUTTER, SPACE } from '../../lib/tokens';
import { PACE_PRESETS_KG, goalProgress, isGoalWeight } from '../../lib/weightGoal';
import type { GoalProgress, WeightGoal } from '../../lib/weightGoal';
import { scheduleWidgetRefresh } from '../../widgets/refreshWidgets';

/** Up to one decimal in the chosen unit, e.g. `70 kg` or `154.3 lb`. */
const shown = (kg: number, unit: WeightUnit) => `${formatAmount(displayWeight(kg, unit))} ${unit}`;

/** The weight body of the Body weight section, with its target in the header. */
export function WeightCard({
  dateKey,
  entry,
  goal,
  onSaveGoal,
  onSaved,
  onChanged,
}: {
  dateKey: string;
  /** The weigh-in already stored for this date. */
  entry: ServerWeightLog | null | undefined;
  /** Account weight goal; undefined while loading, null when unset. */
  goal: WeightGoal | null | undefined;
  onSaveGoal: (goal: WeightGoal | null) => void;
  /** Receives the weigh-in as it will appear once synced, or null once removed. */
  onSaved: (entry: ServerWeightLog | null) => void;
  /** After a weigh-in was removed. */
  onChanged: () => void;
}) {
  const history = useResource('weight:30d', () => api.weight.history('30d'));
  const [input, setInput] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const unit = usePreferences().preferences.weightUnit;

  const entryId = entry?.id;
  const weightKg = entry?.weightKg;
  useEffect(() => setInput(weightKg === undefined ? '' : formatAmount(weightKg)), [entryId, weightKg, dateKey]);

  const series = history.data?.series ?? [];
  const latest = series.at(-1);
  const weekAgo = latest && [...series].reverse().find((point) => point.dateKey <= addDays(latest.dateKey, -7));
  const change = latest && weekAgo ? latest.movingAvg7d - weekAgo.movingAvg7d : null;
  const point = selected === null ? latest : (series[selected] ?? latest);
  const progress = goal && latest ? goalProgress(goal, latest.weightKg, series) : null;

  // Both update the screen first and put the old weigh-in back if the write fails.
  const save = async () => {
    const weightKg = parsePositive(input);
    if (!weightKg || weightKg > 700) return Alert.alert('Check the weight', 'Enter your weight in kilograms.');
    const previous = entry ?? null;
    onSaved({ ...entry, id: entry?.id ?? `pending-weight-${dateKey}`, dateKey, weightKg });
    haptics.success();
    try {
      await outbox.enqueue({ kind: 'weight.save', dateKey, weightKg });
      toast(savedLabel('Weigh-in saved'));
    } catch (error) {
      onSaved(previous);
      Alert.alert('Couldn’t save', errorMessage(error));
    }
  };

  const remove = async (removed: ServerWeightLog) => {
    // A queued save for this date would bring the removed weigh-in back.
    if (outbox.hasUnsentWrites()) return toast('Still syncing your changes. Try again in a moment.');
    onSaved(null);
    haptics.success();
    try {
      await api.weight.remove(removed.id);
      onChanged();
      history.reload();
      scheduleWidgetRefresh();
    } catch (error) {
      onSaved(removed);
      Alert.alert('Couldn’t remove', errorMessage(error));
    }
  };

  return (
    <DetailRow
      title="Weight"
      detail={entry ? shown(entry.weightKg, unit) : latest ? `${shown(latest.weightKg, unit)} · ${shortDate(latest.dateKey)}` : undefined}
    >
      {goal !== undefined ? (
        <Row style={{ justifyContent: 'flex-end', paddingHorizontal: GUTTER }}>
          <Button
            small
            variant="ghost"
            label={goal ? `Target: ${shown(goal.targetWeightKg, unit)}` : 'Set target'}
            onPress={() => setEditingGoal(true)}
          />
        </Row>
      ) : null}
      <View style={{ paddingHorizontal: GUTTER, gap: 12 }}>
        <ErrorBanner message={history.error} onRetry={history.reload} />
        <View>
          <T variant="title">{point ? `${formatAmount(point.weightKg)} kg` : '—'}</T>
          <T variant="label">
            {point
              ? `${shortDate(point.dateKey)} · 7-day avg ${point.movingAvg7d.toFixed(1)} kg${
                  selected === null && change !== null
                    ? ` · ${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(1)} kg / week`
                    : ''
                }`
              : 'Log your first weigh-in below.'}
          </T>
        </View>
        {goal && progress ? <GoalProgressRow goal={goal} progress={progress} unit={unit} /> : null}
        {series.length > 1 ? (
          <LineChart
            height={160}
            values={series.map((p) => p.movingAvg7d)}
            dots={series.map((p) => p.weightKg)}
            labels={series.map((p) => shortDate(p.dateKey))}
            selected={selected}
            onSelect={setSelected}
            accessibilityLabel={`Body weight over 30 days with 7-day average, latest ${latest?.weightKg} kilograms`}
          />
        ) : null}
        <Row style={{ gap: 10, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              label={`Weigh-in for ${longDate(dateKey)} (kg)`}
              keyboardType="decimal-pad"
              value={input}
              onChangeText={setInput}
              placeholder="72.5"
            />
          </View>
          <Button label={entry ? 'Update' : 'Save'} onPress={save} />
        </Row>
        {/* Always laid out, so logging or removing a weigh-in never moves the page. */}
        <Button
          small
          variant="ghost"
          label="Remove this weigh-in"
          disabled={!entry}
          onPress={() => entry && remove(entry)}
        />
      </View>
      {editingGoal ? (
        <GoalSheet
          goal={goal ?? null}
          currentKg={latest?.weightKg ?? null}
          unit={unit}
          onSave={onSaveGoal}
          onClose={() => setEditingGoal(false)}
        />
      ) : null}
    </DetailRow>
  );
}

function GoalProgressRow({ goal, progress, unit }: { goal: WeightGoal; progress: GoalProgress; unit: WeightUnit }) {
  const { colors } = useTheme();
  const { direction, reached, remainingKg, weeklyRateKg, weeksToGoal } = progress;
  const summary =
    direction === 'maintain'
      ? reached
        ? `Holding ${shown(goal.targetWeightKg, unit)}`
        : `${shown(remainingKg, unit)} off target`
      : reached
        ? 'Goal reached'
        : `${Math.round(progress.progressPercent)}% · ${shown(remainingKg, unit)} to go`;
  const rate =
    weeklyRateKg === null
      ? null
      : `${weeklyRateKg > 0 ? '+' : weeklyRateKg < 0 ? '−' : ''}${shown(Math.abs(weeklyRateKg), unit)} / week`;
  const pace =
    rate === null || reached
      ? null
      : weeksToGoal !== null
        ? `About ${weeksToGoal} ${weeksToGoal === 1 ? 'week' : 'weeks'} left at ${rate}`
        : direction === 'maintain'
          ? `Trend ${rate}`
          : `Trending away at ${rate}`;
  return (
    <View style={{ gap: 6 }}>
      <ProgressBar percent={progress.progressPercent} height={6} color={reached ? colors.done : undefined} />
      <Row style={{ justifyContent: 'space-between', gap: 12 }}>
        <T variant="label" color={reached ? colors.done : colors.ink}>
          {summary}
        </T>
        <T variant="caption">{`From ${shown(goal.startWeightKg, unit)}`}</T>
      </Row>
      {pace ? <T variant="caption">{pace}</T> : null}
    </View>
  );
}

function GoalSheet({
  goal,
  currentKg,
  unit,
  onSave,
  onClose,
}: {
  goal: WeightGoal | null;
  /** The latest weigh-in, which a new goal starts from. */
  currentKg: number | null;
  unit: WeightUnit;
  /** Null clears the target. */
  onSave: (goal: WeightGoal | null) => void;
  onClose: () => void;
}) {
  const typed = (kg: number | null | undefined) => (kg == null ? '' : String(displayWeight(kg, unit)));
  const [target, setTarget] = useState(typed(goal?.targetWeightKg));
  const [start, setStart] = useState(typed(goal?.startWeightKg ?? currentKg));
  const [pace, setPace] = useState<number>(
    goal?.weeklyPaceKg ?? (goal && goal.targetWeightKg > goal.startWeightKg ? 0.25 : 0.5),
  );

  const parsedTarget = parsePositive(target);
  const parsedStart = parsePositive(start);
  const showPace = parsedTarget === null || parsedStart === null || Math.abs(parsedTarget - parsedStart) > 0.05;

  const finish = (next: WeightGoal | null) => {
    onSave(next);
    haptics.success();
    toast(next ? 'Target saved' : 'Target cleared');
    onClose();
  };

  const save = () => {
    const targetValue = parsePositive(target);
    const startValue = parsePositive(start);
    const targetWeightKg = targetValue === null ? null : toKg(targetValue, unit);
    const startWeightKg = startValue === null ? null : toKg(startValue, unit);
    if (targetWeightKg === null || startWeightKg === null || !isGoalWeight(targetWeightKg) || !isGoalWeight(startWeightKg)) {
      haptics.error();
      return Alert.alert('Check the weights', `Enter your target and starting weight in ${unit}.`);
    }
    finish(
      Math.abs(targetWeightKg - startWeightKg) > 0.05
        ? { startWeightKg, targetWeightKg, weeklyPaceKg: pace }
        : { startWeightKg, targetWeightKg },
    );
  };

  return (
    <Sheet
      visible
      title="Weight target"
      onClose={onClose}
      footer={
        <>
          <Button label="Save target" onPress={save} />
          {goal ? <Button small variant="ghost" label="Clear target" onPress={() => finish(null)} /> : null}
        </>
      }
    >
      <Field
        label={`Target weight (${unit})`}
        keyboardType="decimal-pad"
        value={target}
        onChangeText={setTarget}
        placeholder={unit === 'kg' ? '70' : '155'}
        autoFocus={!goal}
      />
      <Field
        label={`Starting weight (${unit})`}
        keyboardType="decimal-pad"
        value={start}
        onChangeText={setStart}
        placeholder={unit === 'kg' ? '80' : '176'}
      />
      {showPace ? (
        <View style={{ gap: SPACE.sm }}>
          <T variant="label">Weekly pace</T>
          <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
            {PACE_PRESETS_KG.map((preset) => (
              <Pill
                key={preset}
                label={`${shown(preset, unit)}/wk`}
                selected={pace === preset}
                onPress={() => setPace(preset)}
              />
            ))}
          </Row>
        </View>
      ) : null}
      <T variant="caption">Progress runs from your starting weight to the target, using your latest weigh-in.</T>
    </Sheet>
  );
}
