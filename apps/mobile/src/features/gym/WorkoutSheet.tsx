/** A saved workout: rename it, correct or add sets, or delete it. */
import { toKg } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, Field, Row, Sheet, T, Toggle } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import type { ServerWorkout, ServerWorkoutSet } from '../../lib/api';
import { longDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { outbox } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { parseDecimal } from './draft';
import { savedWorkout } from './savedWorkout';
import type { WorkoutOp } from './savedWorkout';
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
  onWorkoutSaved,
}: {
  workout: ServerWorkout;
  unit: WeightUnit;
  onClose: () => void;
  onChanged: () => void;
  onWorkoutSaved?: (id: string, workout: ServerWorkout | null) => void;
}) {
  const { colors } = useTheme();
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

  /** Saves the full workout through the outbox so offline/pending edits never 404 or race TodayWorkout. */
  const enqueueUpdate = async (nextTitle: string, nextSets: ServerWorkoutSet[]) => {
    const op: WorkoutOp = {
      kind: 'workout.update',
      id: workout.id,
      title: nextTitle.trim() || 'Workout',
      dateKey: workout.dateKey,
      durationMin: workout.durationMin,
      notes: workout.notes,
      ...(workout.variationId ? { variationId: workout.variationId } : {}),
      sets: nextSets.map((set, index) => ({
        id: set.id,
        exerciseId: set.exerciseId,
        exerciseName: set.exerciseName,
        muscleGroup: set.muscleGroup,
        equipment: set.equipment,
        setNumber: index + 1,
        weightKg: set.weightKg,
        reps: set.reps,
        rpe: set.rpe ?? null,
        isWarmup: set.isWarmup,
      })),
    };
    await outbox.enqueue(op);
    const updated = savedWorkout(op, workout.createdAt);
    setWorkout(updated);
    onWorkoutSaved?.(workout.id, updated);
  };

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
      const nextSets = editing.set
        ? workout.sets.map((set) => (set.id === editing.set!.id ? { ...set, ...values } : set))
        : [
            ...workout.sets,
            {
              id: generateUuid(),
              sessionId: workout.id,
              setNumber: workout.sets.length + 1,
              exerciseId: source.exerciseId,
              exerciseName: source.exerciseName,
              muscleGroup: source.muscleGroup,
              equipment: source.equipment,
              ...values,
            },
          ];
      await enqueueUpdate(workout.title, nextSets);
      setEditing(null);
    });
  };

  const removeSet = (setId: string) =>
    run(async () => {
      const nextSets = workout.sets.filter((set) => set.id !== setId);
      setEditing(null);
      if (nextSets.length === 0) {
        await outbox.enqueue({
          kind: 'workout.delete',
          id: workout.id,
          title: workout.title.trim() || 'Workout',
          dateKey: workout.dateKey,
        });
        onWorkoutSaved?.(workout.id, null);
        toast('Workout deleted');
        onClose();
        return;
      }
      await enqueueUpdate(workout.title, nextSets);
    });

  const rename = () =>
    run(async () => {
      await enqueueUpdate(title.trim(), workout.sets);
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
            await outbox.enqueue({
              kind: 'workout.delete',
              id: workout.id,
              title: workout.title.trim() || 'Workout',
              dateKey: workout.dateKey,
            });
            onWorkoutSaved?.(workout.id, null);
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
          <Toggle
            label="Warm-up set"
            value={editing.warmup}
            onChange={(warmup) => setEditing((current) => current && { ...current, warmup })}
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
