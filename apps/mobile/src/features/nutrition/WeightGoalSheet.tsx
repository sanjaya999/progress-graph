/** The target weight, where it starts from and how fast. Kept on this phone. */
import { displayWeight, toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Field, Pill, Row, Sheet, T } from '../../components/ui';
import { formatAmount, parsePositive } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { SPACE } from '../../lib/tokens';
import { PACE_PRESETS_KG, isGoalWeight } from '../../lib/weightGoal';
import type { WeightGoal } from '../../lib/weightGoal';

/** Up to one decimal in the chosen unit, e.g. `70 kg` or `154.3 lb`. */
const shown = (kg: number, unit: WeightUnit) => `${formatAmount(displayWeight(kg, unit))} ${unit}`;

export function WeightGoalSheet({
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
