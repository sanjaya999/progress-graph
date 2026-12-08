/** One split's exercises: add, set counts, reorder, remove. Saving closes back to where it opened. */
import { MAX_VARIATION_NAME } from '@progress-graph/core';
import type { VariationExercise, WorkoutVariation } from '@progress-graph/core';
import { ChevronDown, ChevronUp, Minus, Plus, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, IconButton, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerExercise } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { ExercisePicker } from './ExercisePicker';
import { SPLITS } from './shared';
import { move } from './today';
import { useExercises } from './useExercises';
import { defaultVariation, splitKey, variationsOf } from './variations';

/** The split's default variation being edited; no `id` until the split's first save. */
interface Editing {
  id?: string;
  split: string;
  exercises: VariationExercise[];
}

type Page = { kind: 'edit'; editing: Editing } | { kind: 'pick'; editing: Editing };

/** Which split's exercises to edit: the given variation, else the split's default, else a new plan. */
export interface PlanFocus {
  split: string;
  variationId: string | null;
}

const MAX_SETS = 20;

function initialEditing(variations: readonly WorkoutVariation[], focus: PlanFocus): Editing {
  const own = variationsOf(variations, focus.split);
  const variation = own.find((v) => v.id === focus.variationId) ?? defaultVariation(own);
  if (variation) {
    return { id: variation.id, split: variation.split, exercises: [...variation.exercises] };
  }
  return { split: focus.split.trim().replace(/\s+/g, ' '), exercises: [] };
}

export function PlanSheet({
  variations,
  focus,
  onSaved,
  onChanged,
  onClose,
}: {
  variations: readonly WorkoutVariation[];
  focus: PlanFocus;
  onSaved: (variation: WorkoutVariation) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const catalog = useExercises();
  const [page, setPage] = useState<Page>(() => ({ kind: 'edit', editing: initialEditing(variations, focus) }));
  const [busy, setBusy] = useState(false);
  /** False once saved: the sheet slides away, then calls `onClose`. */
  const [visible, setVisible] = useState(true);

  const editing = page.editing;
  const edit = (change: (current: Editing) => Editing) =>
    setPage((current) => ({ kind: 'edit', editing: change(current.editing) }));
  const pickedSplit = SPLITS.find((split) => splitKey(split.value) === splitKey(editing.split));
  const addedIds = useMemo(() => new Set(editing.exercises.map((exercise) => exercise.exerciseId)), [editing.exercises]);

  const save = async () => {
    setBusy(true);
    try {
      const { exercises } = editing;
      const { variation } = editing.id
        ? await api.gym.updateVariation(editing.id, { exercises })
        : await api.gym.createVariation({ split: editing.split, name: editing.split.slice(0, MAX_VARIATION_NAME).trimEnd(), exercises });
      onSaved(variation);
      onChanged();
      haptics.success();
      toast(`${editing.split} exercises saved`);
      setVisible(false);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const addExercise = (exercise: ServerExercise) => {
    if (page.kind !== 'pick') return;
    haptics.tap();
    setPage({
      kind: 'edit',
      editing: {
        ...page.editing,
        exercises: [
          ...page.editing.exercises,
          {
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            muscleGroup: exercise.muscleGroup,
            equipment: exercise.equipment,
            sets: 3,
            warmupSets: 0,
          },
        ],
      },
    });
  };

  return (
    <Sheet
      visible={visible}
      full
      scroll={page.kind !== 'pick'}
      title={page.kind === 'pick' ? `Add to ${editing.split}` : `${editing.split} exercises`}
      onBack={page.kind === 'pick' ? () => setPage({ kind: 'edit', editing: page.editing }) : undefined}
      onClose={onClose}
      footer={
        page.kind === 'edit' ? (
          <Button label="Save exercises" loading={busy} onPress={save} />
        ) : undefined
      }
    >
      {page.kind === 'pick' ? (
        <ExercisePicker catalog={catalog} split={pickedSplit ?? undefined} addedIds={addedIds} onPick={addExercise} />
      ) : (
        <ExerciseListEditor
          editing={editing}
          onChange={edit}
          onAdd={() => setPage({ kind: 'pick', editing })}
        />
      )}
    </Sheet>
  );
}

function ExerciseListEditor({
  editing,
  onChange,
  onAdd,
}: {
  editing: Editing;
  onChange: (change: (current: Editing) => Editing) => void;
  onAdd: () => void;
}) {
  const { colors } = useTheme();
  const setExercises = (change: (exercises: VariationExercise[]) => VariationExercise[]) =>
    onChange((current) => ({ ...current, exercises: change(current.exercises) }));
  const setSets = (index: number, sets: number) =>
    setExercises((exercises) =>
      exercises.map((exercise, i) => (i === index ? { ...exercise, sets: Math.min(MAX_SETS, Math.max(1, sets)) } : exercise)),
    );

  return (
    <>
      <T variant="label">
        {editing.exercises.length > 0
          ? `These exercises show up every ${editing.split} day.`
          : `Add the exercises you do on ${editing.split} days.`}
      </T>
      {editing.exercises.length > 0 ? (
        <View style={{ marginHorizontal: -GUTTER }}>
          {editing.exercises.map((exercise, index) => (
            <View
              key={exercise.exerciseId}
              style={{
                paddingHorizontal: GUTTER,
                paddingVertical: SPACE.md,
                gap: SPACE.sm,
                borderTopWidth: HAIRLINE,
                borderTopColor: colors.hairline,
              }}
            >
              <Row style={{ gap: SPACE.md }}>
                <EquipmentIcon equipment={exercise.equipment} size={28} />
                <T variant="strong" numberOfLines={1} style={{ flex: 1 }}>
                  {exercise.exerciseName}
                </T>
                <IconButton
                  plain
                  icon={Trash2}
                  size={32}
                  color={colors.ink2}
                  label={`Remove ${exercise.exerciseName}`}
                  onPress={() => setExercises((exercises) => exercises.filter((_, i) => i !== index))}
                />
              </Row>
              <Row style={{ gap: SPACE.sm }}>
                <IconButton
                  icon={Minus}
                  size={CONTROL.buttonSmall}
                  label={`Fewer sets of ${exercise.exerciseName}`}
                  onPress={() => setSets(index, exercise.sets - 1)}
                />
                <T variant="strong" style={{ minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
                  {`${exercise.sets} ${exercise.sets === 1 ? 'set' : 'sets'}`}
                </T>
                <IconButton
                  icon={Plus}
                  size={CONTROL.buttonSmall}
                  label={`More sets of ${exercise.exerciseName}`}
                  onPress={() => setSets(index, exercise.sets + 1)}
                />
                <View style={{ flex: 1 }} />
                <IconButton
                  plain
                  icon={ChevronUp}
                  size={CONTROL.buttonSmall}
                  color={index === 0 ? colors.strong : colors.ink}
                  label={`Move ${exercise.exerciseName} up`}
                  onPress={() => index > 0 && setExercises((exercises) => move(exercises, index, index - 1))}
                />
                <IconButton
                  plain
                  icon={ChevronDown}
                  size={CONTROL.buttonSmall}
                  color={index === editing.exercises.length - 1 ? colors.strong : colors.ink}
                  label={`Move ${exercise.exerciseName} down`}
                  onPress={() =>
                    index < editing.exercises.length - 1 && setExercises((exercises) => move(exercises, index, index + 1))
                  }
                />
              </Row>
            </View>
          ))}
          <Divider />
        </View>
      ) : null}
      <Button variant="secondary" icon={Plus} label="Add exercise" onPress={onAdd} />
    </>
  );
}
