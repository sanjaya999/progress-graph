/** The sheet with the workouts of the last weeks; each opens to be corrected. */
import type { WeightUnit } from '@progress-graph/core';
import { ChevronRight } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { EquipmentIcon } from '../../components/EquipmentIcon';
import { Button, Divider, EmptyState, ErrorBanner, Loading, Sheet, T } from '../../components/ui';
import type { ServerWorkout } from '../../lib/api';
import { longDate } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { volumeText } from './shared';

const WorkoutRow = memo(function WorkoutRow({
  workout,
  unit,
  onOpen,
}: {
  workout: ServerWorkout;
  unit: WeightUnit;
  onOpen: (workout: ServerWorkout) => void;
}) {
  const { colors } = useTheme();
  const names = [...new Set(workout.sets.map((set) => set.exerciseName))];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${workout.title}, ${longDate(workout.dateKey)}`}
        onPress={() => onOpen(workout)}
        android_ripple={{ color: colors.hairline }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: GUTTER, paddingVertical: 14 }}
      >
        <EquipmentIcon equipment={workout.sets[0]?.equipment ?? 'barbell'} size={28} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1}>
            {workout.title}
          </T>
          <T variant="caption">
            {`${longDate(workout.dateKey)} · ${workout.workingSetsCount} sets · ${volumeText(workout.totalVolumeKg, unit)} ${unit}`}
          </T>
          {names.length > 0 ? (
            <T variant="caption" numberOfLines={1}>
              {names.join(', ')}
            </T>
          ) : null}
        </View>
        <ChevronRight size={18} color={colors.ink3} />
      </Pressable>
      <Divider inset={GUTTER} />
    </>
  );
});

export function RecentWorkoutsSheet({
  recent,
  error,
  unit,
  onOpen,
  onLog,
  onRetry,
  onClose,
}: {
  recent: readonly ServerWorkout[] | undefined;
  error: string | null;
  unit: WeightUnit;
  onOpen: (workout: ServerWorkout) => void;
  onLog: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible full title="Recent workouts" onClose={onClose}>
      {!recent ? (
        error ? <ErrorBanner message={error} onRetry={onRetry} /> : <Loading />
      ) : recent.length === 0 ? (
        <EmptyState text="No workouts yet." action={<Button small label="Log your first" onPress={onLog} />} />
      ) : (
        <View style={{ marginHorizontal: -GUTTER, marginTop: -GUTTER }}>
          {recent.map((workout) => (
            <WorkoutRow key={workout.id} workout={workout} unit={unit} onOpen={onOpen} />
          ))}
        </View>
      )}
    </Sheet>
  );
}
