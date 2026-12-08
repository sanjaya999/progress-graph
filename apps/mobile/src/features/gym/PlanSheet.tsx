/** The machines of each split's variations: add, rename, reorder, make default, delete. */
import type { VariationExercise, WorkoutVariation } from '@progress-graph/core';
import { ChevronDown, ChevronUp, Minus, Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, Field, IconButton, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerExercise } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { ExercisePicker } from './ExercisePicker';
import { SPLITS } from './shared';
import { useExercises } from './useExercises';
import { move } from './today';
import { defaultVariation, nextVariationName, splitKey, variationsOf } from './variations';

/** A variation being edited; no `id` until it is first saved. */
interface Editing {
  id?: string;
  split: string;
  name: string;
  exercises: VariationExercise[];
  isDefault: boolean;
}

type Page = { kind: 'list' } | { kind: 'edit'; editing: Editing } | { kind: 'pick'; editing: Editing };

/** A split to open straight at: the variation given, else its default, else a new first one. */
export interface PlanFocus {
  split: string;
  variationId: string | null;
}

const MAX_SETS = 20;

function firstPage(variations: readonly WorkoutVariation[], focus: PlanFocus | undefined): Page {
  if (!focus) return { kind: 'list' };
  const own = variationsOf(variations, focus.split);
  const variation = own.find((v) => v.id === focus.variationId) ?? defaultVariation(own);
  return {
    kind: 'edit',
    editing: variation
      ? { ...variation, exercises: [...variation.exercises] }
      : { split: focus.split, name: nextVariationName(focus.split, []), exercises: [], isDefault: true },
  };
}

export function PlanSheet({
  splits,
  variations,
  focus,
  onChanged,
  onClose,
}: {
  /** The week's training splits, Monday first. */
  splits: readonly string[];
  variations: readonly WorkoutVariation[];
  focus?: PlanFocus;
  onChanged: () => void;
  onClose: () => void;
}) {
  const catalog = useExercises();
  const [items, setItems] = useState<readonly WorkoutVariation[]>(variations);
  const [page, setPage] = useState<Page>(() => firstPage(variations, focus));
  const [busy, setBusy] = useState(false);

  useEffect(() => setItems(variations), [variations]);

  // Variations of a split no longer in the schedule stay reachable, to move or delete.
  const shown = useMemo(() => {
    const labels = new Map(splits.map((split) => [splitKey(split), split]));
    for (const variation of items) if (!labels.has(splitKey(variation.split))) labels.set(splitKey(variation.split), variation.split);
    return [...labels.values()];
  }, [splits, items]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
      onChanged();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = (editing: Editing) =>
    run(async () => {
      const name = editing.name.trim();
      if (!name) throw new Error('Give the variation a name.');
      const body = { name, exercises: editing.exercises };
      const { variation } = editing.id
        ? await api.gym.updateVariation(editing.id, body)
        : await api.gym.createVariation({ ...body, split: editing.split });
      setItems((current) => [...current.filter((item) => item.id !== variation.id), variation]);
      haptics.success();
      toast(`${variation.name} saved`);
      setPage({ kind: 'list' });
    });

  const makeDefault = (editing: Editing & { id: string }) =>
    run(async () => {
      const { variation } = await api.gym.updateVariation(editing.id, { isDefault: true });
      const key = splitKey(variation.split);
      setItems((current) =>
        current.map((item) =>
          item.id === variation.id ? variation : splitKey(item.split) === key ? { ...item, isDefault: false } : item,
        ),
      );
      haptics.success();
      setPage({ kind: 'edit', editing: { ...editing, isDefault: true } });
    });

  const remove = (editing: Editing & { id: string }) =>
    Alert.alert(`Delete ${editing.name}?`, 'Workouts trained as it stay, without a variation.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await api.gym.removeVariation(editing.id);
            setItems((current) => current.filter((item) => item.id !== editing.id));
            haptics.success();
            setPage({ kind: 'list' });
          }),
      },
    ]);

  const reorder = (split: string, from: number, to: number) => {
    const ids = variationsOf(items, split).map((variation) => variation.id);
    if (to < 0 || to >= ids.length) return;
    haptics.tap();
    void run(async () => {
      const { variations: saved } = await api.gym.reorderVariations(move(ids, from, to));
      setItems(saved);
    });
  };

  const editing = page.kind === 'list' ? null : page.editing;
  const edit = (change: (current: Editing) => Editing) =>
    setPage((current) => (current.kind === 'edit' ? { kind: 'edit', editing: change(current.editing) } : current));
  const pickedSplit = editing && SPLITS.find((split) => splitKey(split.value) === splitKey(editing.split));
  const addedIds = useMemo(() => new Set(editing?.exercises.map((exercise) => exercise.exerciseId)), [editing]);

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

  const saved = editing?.id ? { ...editing, id: editing.id } : null;

  return (
    <Sheet
      visible
      full
      scroll={page.kind !== 'pick'}
      title={page.kind === 'list' ? 'Machines by split' : page.kind === 'pick' ? 'Add machine' : editing?.name.trim() || 'Variation'}
      onBack={
        page.kind === 'edit'
          ? () => setPage({ kind: 'list' })
          : page.kind === 'pick'
            ? () => setPage({ kind: 'edit', editing: page.editing })
            : undefined
      }
      onClose={onClose}
      footer={
        page.kind === 'edit' ? (
          <>
            <Button label="Save variation" loading={busy} onPress={() => save(page.editing)} />
            {saved && !saved.isDefault ? (
              <Button small variant="ghost" label="Make default" disabled={busy} onPress={() => makeDefault(saved)} />
            ) : null}
            {saved ? (
              <Button small variant="danger" label="Delete variation" disabled={busy} onPress={() => remove(saved)} />
            ) : null}
          </>
        ) : undefined
      }
    >
      {page.kind === 'pick' ? (
        <ExercisePicker catalog={catalog} split={pickedSplit ?? undefined} addedIds={addedIds} onPick={addExercise} />
      ) : page.kind === 'edit' ? (
        <VariationEditor
          editing={page.editing}
          onChange={edit}
          onAdd={() => setPage({ kind: 'pick', editing: page.editing })}
        />
      ) : (
        <>
          <T variant="label">
            Plan the machines for each way you train a split, like Pull A and Pull B. Today’s card lets you pick one.
          </T>
          {shown.map((split) => {
            const own = variationsOf(items, split);
            return (
              <View key={splitKey(split)} style={{ gap: SPACE.sm }}>
                <T variant="strong">{split}</T>
                {own.map((variation, index) => (
                  <VariationRow
                    key={variation.id}
                    variation={variation}
                    first={index === 0}
                    last={index === own.length - 1}
                    onOpen={() => setPage({ kind: 'edit', editing: { ...variation, exercises: [...variation.exercises] } })}
                    onMove={(by) => reorder(split, index, index + by)}
                  />
                ))}
                <Button
                  small
                  variant="secondary"
                  icon={Plus}
                  label={own.length ? 'Add variation' : `Add ${nextVariationName(split, [])}`}
                  disabled={busy}
                  onPress={() =>
                    setPage({
                      kind: 'edit',
                      editing: {
                        split,
                        name: nextVariationName(split, own.map((variation) => variation.name)),
                        exercises: [],
                        isDefault: own.length === 0,
                      },
                    })
                  }
                />
              </View>
            );
          })}
        </>
      )}
    </Sheet>
  );
}

function VariationRow({
  variation,
  first,
  last,
  onOpen,
  onMove,
}: {
  variation: WorkoutVariation;
  first: boolean;
  last: boolean;
  onOpen: () => void;
  onMove: (by: -1 | 1) => void;
}) {
  const { colors } = useTheme();
  const count = variation.exercises.length;
  return (
    <Row style={{ gap: SPACE.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${variation.name}${variation.isDefault ? ', default' : ''}, ${count} machines`}
        onPress={onOpen}
        android_ripple={{ color: colors.hairline }}
        style={{ flex: 1, paddingVertical: SPACE.sm }}
      >
        <T variant="strong" numberOfLines={1}>
          {variation.isDefault ? `★ ${variation.name}` : variation.name}
        </T>
        <T variant="caption" numberOfLines={1}>
          {count ? variation.exercises.map((exercise) => exercise.exerciseName).join(', ') : 'No machines yet'}
        </T>
      </Pressable>
      <IconButton
        plain
        icon={ChevronUp}
        size={CONTROL.buttonSmall}
        color={first ? colors.strong : colors.ink}
        label={`Move ${variation.name} up`}
        onPress={() => !first && onMove(-1)}
      />
      <IconButton
        plain
        icon={ChevronDown}
        size={CONTROL.buttonSmall}
        color={last ? colors.strong : colors.ink}
        label={`Move ${variation.name} down`}
        onPress={() => !last && onMove(1)}
      />
    </Row>
  );
}

function VariationEditor({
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
      <Field
        label="Name"
        value={editing.name}
        onChangeText={(name) => onChange((current) => ({ ...current, name }))}
        maxLength={40}
      />
      <T variant="label">{`For ${editing.split} days${editing.isDefault ? ' · ★ Default' : ''}`}</T>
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
      {editing.exercises.length === 0 ? <T variant="label">Add the machines you use, in the order you train them.</T> : null}
      <Button variant="secondary" icon={Plus} label="Add machine or exercise" onPress={onAdd} />
    </>
  );
}
