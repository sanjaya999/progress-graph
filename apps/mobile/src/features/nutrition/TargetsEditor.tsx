import type { NutritionTarget } from '@progress-graph/core';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Field, Sheet } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';

const FIELDS = [
  { key: 'calories', label: 'Calories (kcal)', min: 1 },
  { key: 'protein', label: 'Protein (g)', min: 0 },
  { key: 'carbs', label: 'Carbs (g)', min: 0 },
  { key: 'fat', label: 'Fat (g)', min: 0 },
  { key: 'waterMl', label: 'Water (ml)', min: 1 },
] as const;

export function TargetsEditor({
  target,
  onClose,
  onSaved,
}: {
  target: NutritionTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState(
    () => Object.fromEntries(FIELDS.map(({ key }) => [key, String(target[key])])) as Record<keyof NutritionTarget, string>,
  );
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next = {} as NutritionTarget;
    for (const { key, label, min } of FIELDS) {
      const value = Number(values[key]);
      if (!values[key].trim() || !Number.isInteger(value) || value < min || value > 1_000_000) {
        return Alert.alert('Check the numbers', `${label} must be a whole number of at least ${min}.`);
      }
      next[key] = value;
    }
    setBusy(true);
    try {
      await api.nutrition.saveTarget(next);
      haptics.success();
      toast('Targets saved');
      onSaved();
      onClose();
    } catch (error) {
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible title="Daily targets" onClose={onClose} footer={<Button label="Save targets" onPress={save} loading={busy} />}>
      {FIELDS.map(({ key, label }) => (
        <Field
          key={key}
          label={label}
          keyboardType="number-pad"
          value={values[key]}
          onChangeText={(value) => setValues((current) => ({ ...current, [key]: value }))}
        />
      ))}
    </Sheet>
  );
}
