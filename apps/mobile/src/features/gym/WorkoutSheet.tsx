/** A saved workout: rename it, correct or add sets, or delete it. */
import { toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, Field, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerWorkout, ServerWorkoutSet } from '../../lib/api';
import { longDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import { parseDecimal } from './draft';
import { weightNumber, weightText } from './shared';

/** `set` is the row being corrected; without it a new set is added. */
interface Editing {
  exerciseId: string;
  set?: ServerWorkoutSet;
  weight: string;
  reps: string;
  rpe: string;
  warmup: boolean;
}

function byExercise(sets: ServerWorkoutSet[]): ServerWorkoutSet[][] {
  const groups = new Map<string, ServerWorkoutSet[]>();
  for (const set of sets) {
    const group = groups.get(set.exerciseId);
    if (group) group.push(set);
    else groups.set(set.exerciseId, [set]);
  }
  return [...groups.values()];
}

export function WorkoutSheet({
  workout: initial,
  unit,
  onClose,
  onChanged,
}: {
  workout: ServerWorkout;
  unit: WeightUnit;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const [workout, setWorkout] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      haptics.success();
      onChanged();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => setWorkout((await api.gym.workout(workout.id)).workout);

  const edit = (set: ServerWorkoutSet, add: boolean) => {
    haptics.select();
    setEditing({
      exerciseId: set.exerciseId,
      set: add ? undefined : set,
      weight: weightNumber(set.weightKg, unit),
      reps: String(set.reps),
      rpe: add || set.rpe == null ? '' : String(set.rpe),
      warmup: add ? false : set.isWarmup,
    });
  };

  const saveSet = (source: ServerWorkoutSet) => {
    if (!editing) return;
    const weight = parseDecimal(editing.weight);
    const reps = parseDecimal(editing.reps);
    const rpe = parseDecimal(editing.rpe);
    if (weight === null || reps === null || !Number.isInteger(reps) || reps < 1) {
      return Alert.alert('Check the set', 'Enter a weight and whole reps.');
    }
    if (editing.rpe.trim() && (rpe === null || rpe < 1 || rpe > 10 || !Number.isInteger(rpe * 2))) {
      return Alert.alert('Check the RPE', 'RPE runs from 1 to 10 in half steps.');
    }
    // An untouched weight keeps its exact stored value across unit conversion.
    const unchanged = editing.set && editing.weight === weightNumber(editing.set.weightKg, unit);
    const values = {
      weightKg: unchanged ? editing.set!.weightKg : toKg(weight, unit),
      reps,
      rpe,
      isWarmup: editing.warmup,
    };
    run(async () => {
      if (editing.set) {
        await api.gym.updateSet(editing.set.id, values);
      } else {
        await api.gym.addSet(workout.id, {
          ...values,
          exerciseId: source.exerciseId,
          exerciseName: source.exerciseName,
          muscleGroup: source.muscleGroup,
          equipment: source.equipment,
        });
      }
      setEditing(null);
      await reload();
    });
  };

  const removeSet = (setId: string) =>
    run(async () => {
      await api.gym.removeSet(setId);
      setEditing(null);
      await reload();
    });

  const rename = () =>
    run(async () => {
      const { workout: saved } = await api.gym.updateWorkout(workout.id, { title: title.trim() });
      setWorkout(saved);
      toast('Workout renamed');
    });

  const remove = () =>
    Alert.alert('Delete this workout?', 'Its sets leave your records and charts.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await api.gym.removeWorkout(workout.id);
            toast('Workout deleted');
            onClose();
          }),
      },
    ]);

  const editor = (source: ServerWorkoutSet) =>
    editing ? (
      <View style={{ gap: SPACE.sm, padding: SPACE.md, borderRadius: RADIUS.md, borderWidth: HAIRLINE, borderColor: colors.hairline }}>
        <T variant="strong">{editing.set ? 'Edit set' : 'New set'}</T>
        <Row style={{ gap: 8 }}>
          {(
            [
              ['weight', `Weight (${unit})`, 'decimal-pad'],
              ['reps', 'Reps', 'number-pad'],
              ['rpe', 'RPE', 'decimal-pad'],
            ] as const
          ).map(([field, label, keyboard]) => (
            <View key={field} style={{ flex: 1 }}>
              <Field
                label={label}
                keyboardType={keyboard}
                selectTextOnFocus
                value={editing[field]}
                onChangeText={(value) => setEditing((current) => current && { ...current, [field]: value })}
              />
            </View>
          ))}
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <T>Warm-up set</T>
          <Switch
            accessibilityLabel="Warm-up set"
            value={editing.warmup}
            onValueChange={(warmup) => setEditing((current) => current && { ...current, warmup })}
            trackColor={{ true: surfaces.primary, false: colors.strong }}
            thumbColor={editing.warmup ? colors.onPrimary : '#FFFFFF'}
          />
        </Row>
        <Row style={{ gap: 8 }}>
          <Button small style={{ flex: 1 }} label="Save set" onPress={() => saveSet(source)} loading={busy} />
          <Button small variant="secondary" label="Cancel" onPress={() => setEditing(null)} />
          {editing.set ? (
            <Button small variant="danger" label="Delete" disabled={busy} onPress={() => removeSet(editing.set!.id)} />
          ) : null}
        </Row>
      </View>
    ) : null;

  return (
    <Sheet visible full title={longDate(workout.dateKey)} onClose={onClose}>
      <Row style={{ gap: 10, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} />
        </View>
        {title.trim() && title.trim() !== workout.title ? <Button label="Save" onPress={rename} loading={busy} /> : null}
      </Row>
      <T variant="label">
        {[
          workout.durationMin ? `${workout.durationMin} min` : null,
          `${workout.workingSetsCount} working sets`,
          `${weightText(workout.totalVolumeKg, unit)} volume`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </T>
      {workout.notes ? <T>{workout.notes}</T> : null}

      {byExercise(workout.sets).map((sets) => (
        <View key={sets[0].exerciseId} style={{ gap: 4 }}>
          <Divider />
          <Row style={{ gap: 12, paddingVertical: 8 }}>
            <EquipmentIcon equipment={sets[0].equipment} size={28} />
            <T variant="strong" style={{ flex: 1 }}>
              {sets[0].exerciseName}
            </T>
          </Row>
          {sets.map((set, index) => (
            <View key={set.id}>
              {editing?.set?.id === set.id ? (
                editor(set)
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint="Edit this set"
                  onPress={() => edit(set, false)}
                  android_ripple={{ color: colors.hairline }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}
                >
                  <T variant="label" style={{ width: 28 }}>
                    {set.isWarmup ? 'W' : sets.slice(0, index + 1).filter((s) => !s.isWarmup).length}
                  </T>
                  <T variant="strong" style={{ flex: 1 }} muted={set.isWarmup}>
                    {`${weightText(set.weightKg, unit)} × ${set.reps}`}
                  </T>
                  <T variant="caption">{set.rpe == null ? '' : `RPE ${set.rpe}`}</T>
                </Pressable>
              )}
            </View>
          ))}
          {editing && !editing.set && editing.exerciseId === sets[0].exerciseId ? (
            editor(sets[sets.length - 1])
          ) : (
            <Button small variant="ghost" icon={Plus} label="Add set" onPress={() => edit(sets[sets.length - 1], true)} />
          )}
        </View>
      ))}

      <Button variant="danger" label="Delete workout" onPress={remove} disabled={busy} />
    </Sheet>
  );
}
