/** Searchable machine catalog filtered by muscle group and equipment. */
import { EQUIPMENT_TYPES, MUSCLE_GROUPS } from '@progress-graph/core';
import type { EquipmentType, MuscleGroup } from '@progress-graph/core';
import { Check, Plus } from 'lucide-react-native';
import { memo, useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, EmptyState, ErrorBanner, Field, PillRow, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerExercise } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { EQUIPMENT_LABEL, MUSCLE_LABEL } from './shared';
import type { useExercises } from './useExercises';

const ROW_HEIGHT = 64;

const ExerciseRow = memo(function ExerciseRow({
  exercise,
  added,
  onPick,
  onDelete,
}: {
  exercise: ServerExercise;
  added: boolean;
  onPick: (exercise: ServerExercise) => void;
  onDelete: (exercise: ServerExercise) => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={added ? `${exercise.name}, already in this workout` : `Add ${exercise.name}`}
      accessibilityHint={exercise.isCustom ? 'Long press to delete this custom machine' : undefined}
      accessibilityState={{ disabled: added }}
      disabled={added}
      onPress={() => onPick(exercise)}
      onLongPress={exercise.isCustom ? () => onDelete(exercise) : undefined}
      android_ripple={{ color: colors.hairline }}
      style={{
        height: ROW_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: GUTTER,
        borderBottomWidth: 1,
        borderBottomColor: colors.hairline,
      }}
    >
      <View style={{ opacity: added ? 0.45 : 1 }}>
        <EquipmentIcon equipment={exercise.equipment} size={30} />
      </View>
      <View style={{ flex: 1, opacity: added ? 0.45 : 1 }}>
        <T variant="strong" numberOfLines={1}>
          {exercise.name}
        </T>
        <T variant="caption" numberOfLines={1}>
          {[
            MUSCLE_LABEL[exercise.muscleGroup],
            EQUIPMENT_LABEL[exercise.equipment],
            exercise.isCustom ? 'Custom' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </T>
      </View>
      {added ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Check size={16} color={colors.ink2} />
          <T variant="caption">Added</T>
        </View>
      ) : (
        <Plus size={18} color={colors.ink} />
      )}
    </Pressable>
  );
});

function CreateExercise({
  initialName,
  initialMuscle,
  onCreated,
  onCancel,
}: {
  initialName: string;
  initialMuscle: MuscleGroup;
  onCreated: (exercise: ServerExercise) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [muscle, setMuscle] = useState<MuscleGroup>(initialMuscle);
  const [equipment, setEquipment] = useState<EquipmentType>('machine_press');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim()) return Alert.alert('Name the machine', 'A name is required.');
    setBusy(true);
    try {
      const { exercise } = await api.gym.createExercise({ name: name.trim(), muscleGroup: muscle, equipment });
      haptics.success();
      toast('Custom machine saved');
      onCreated(exercise);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: GUTTER, gap: 16 }}>
      <Field label="Machine name" value={name} onChangeText={setName} maxLength={120} placeholder="Hammer chest press" />
      <View>
        <T variant="label">Muscle group</T>
        <PillRow
          inset={0}
          options={MUSCLE_GROUPS.map((value) => ({ value, label: MUSCLE_LABEL[value] }))}
          value={muscle}
          onChange={setMuscle}
        />
      </View>
      <View>
        <T variant="label">Equipment</T>
        <PillRow
          inset={0}
          options={EQUIPMENT_TYPES.map((value) => ({
            value,
            label: EQUIPMENT_LABEL[value],
            leading: (ink: string) => <EquipmentIcon equipment={value} size={18} color={ink} />,
          }))}
          value={equipment}
          onChange={setEquipment}
        />
      </View>
      <Button label="Save machine" onPress={create} loading={busy} />
      <Button variant="ghost" label="Back to catalog" onPress={onCancel} />
    </ScrollView>
  );
}

export function ExercisePicker({
  catalog,
  split,
  addedIds,
  onPick,
}: {
  catalog: ReturnType<typeof useExercises>;
  /** The chosen split preset, offered as the first muscle filter. */
  split?: { value: string; muscles: MuscleGroup[] };
  addedIds: ReadonlySet<string>;
  onPick: (exercise: ServerExercise) => void;
}) {
  const [search, setSearch] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup | 'all' | 'split'>(split ? 'split' : 'all');
  const [equipment, setEquipment] = useState<EquipmentType | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const { exercises, remove } = catalog;

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return exercises.filter(
      (e) =>
        (muscle === 'all' || (muscle === 'split' ? split?.muscles.includes(e.muscleGroup) : e.muscleGroup === muscle)) &&
        (equipment === 'all' || e.equipment === equipment) &&
        (!query ||
          `${e.name} ${MUSCLE_LABEL[e.muscleGroup]} ${EQUIPMENT_LABEL[e.equipment]}`.toLowerCase().includes(query)),
    );
  }, [exercises, search, muscle, equipment, split]);

  const confirmDelete = useCallback(
    (exercise: ServerExercise) =>
      Alert.alert(`Delete ${exercise.name}?`, 'Sets you already logged are kept.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            api.gym
              .removeExercise(exercise.id)
              .then(() => remove(exercise.id))
              .catch((error) => toast(errorMessage(error), { alert: true })),
        },
      ]),
    [remove],
  );

  if (creating) {
    return (
      <CreateExercise
        initialName={search.trim()}
        initialMuscle={muscle !== 'all' && muscle !== 'split' ? muscle : (split?.muscles[0] ?? 'chest')}
        onCancel={() => setCreating(false)}
        onCreated={(exercise) => {
          catalog.add(exercise);
          setCreating(false);
          onPick(exercise);
        }}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 12 }}>
        <Field placeholder="Search machines" value={search} onChangeText={setSearch} autoCorrect={false} />
      </View>
      <View>
        <PillRow
          options={[
            ...(split ? [{ value: 'split' as const, label: `${split.value} day` }] : []),
            { value: 'all' as const, label: 'All muscles' },
            ...MUSCLE_GROUPS.map((value) => ({ value, label: MUSCLE_LABEL[value] })),
          ]}
          value={muscle}
          onChange={setMuscle}
        />
        <PillRow
          options={[
            { value: 'all' as const, label: 'All equipment' },
            ...EQUIPMENT_TYPES.map((value) => ({
              value,
              label: EQUIPMENT_LABEL[value],
              leading: (ink: string) => <EquipmentIcon equipment={value} size={18} color={ink} />,
            })),
          ]}
          value={equipment}
          onChange={setEquipment}
        />
      </View>
      <Divider />
      <ErrorBanner message={catalog.error} onRetry={catalog.reload} />
      <FlatList
        data={visible}
        keyExtractor={(exercise) => exercise.id}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        windowSize={7}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        extraData={addedIds}
        ListEmptyComponent={<EmptyState text="No machine matches. Create it below." />}
        ListFooterComponent={
          <View style={{ padding: GUTTER }}>
            <Button variant="secondary" icon={Plus} label="Create Custom Machine" onPress={() => setCreating(true)} />
          </View>
        }
        renderItem={({ item }) => (
          <ExerciseRow exercise={item} added={addedIds.has(item.id)} onPick={onPick} onDelete={confirmDelete} />
        )}
      />
    </View>
  );
}
