import type { WeightUnit } from '@progress-graph/core';
import { Check } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { HAIRLINE, RADIUS } from '../../lib/tokens';
import type { DraftSet } from './draft';
import { weightNumber } from './shared';

export interface PreviousSet {
  weightKg: number;
  reps: number;
}

const COLUMN = { number: 28, weight: 60, reps: 44, rpe: 42, check: 38 };

export function SetHeader({ unit }: { unit: WeightUnit }) {
  return (
    <View style={styles.row}>
      <T variant="caption" style={[styles.centered, { width: COLUMN.number }]}>
        Set
      </T>
      <T variant="caption" style={{ flex: 1 }}>
        Prev
      </T>
      <T variant="caption" style={[styles.centered, { width: COLUMN.weight }]}>
        {unit}
      </T>
      <T variant="caption" style={[styles.centered, { width: COLUMN.reps }]}>
        Reps
      </T>
      <T variant="caption" style={[styles.centered, { width: COLUMN.rpe }]}>
        RPE
      </T>
      <View style={{ width: COLUMN.check }} />
    </View>
  );
}

function Cell({ width, done, ...props }: TextInputProps & { width: number; done: boolean }) {
  const { colors, surfaces, mode } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.ink3}
      selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
      cursorColor={colors.ink}
      keyboardAppearance={mode}
      selectTextOnFocus
      maxLength={7}
      {...props}
      style={[
        styles.input,
        { width, color: colors.ink, borderColor: done ? 'transparent' : colors.strong },
        done && { backgroundColor: surfaces.sunken },
      ]}
    />
  );
}

export const SetRow = memo(function SetRow({
  blockKey,
  set,
  label,
  previous,
  placeholder,
  unit,
  onChange,
  onToggle,
  onRemove,
  onCommit,
}: {
  blockKey: string;
  set: DraftSet;
  /** Working-set number, or "W". */
  label: string;
  /** The matching set from the last session. */
  previous: PreviousSet | undefined;
  /** Resolved placeholder values matching what ticking an empty row will save. */
  placeholder?: { weight?: string; reps?: string };
  unit: WeightUnit;
  onChange: (blockKey: string, setKey: string, patch: Partial<DraftSet>) => void;
  onToggle: (blockKey: string, setKey: string) => void;
  /** Absent where rows can't switch to warm-up or be deleted, as on today's machines. */
  onRemove?: (blockKey: string, setKey: string) => void;
  /** Called when a field loses focus, to save an edited set. */
  onCommit?: (blockKey: string, setKey: string) => void;
}) {
  const { colors, surfaces } = useTheme();
  const prevWeight = previous ? weightNumber(previous.weightKg, unit) : undefined;
  const weightPlaceholder = placeholder?.weight ?? prevWeight;
  const repsPlaceholder = placeholder?.reps ?? (previous ? String(previous.reps) : undefined);
  const setDesc = set.warmup ? 'Warm-up set' : `Set ${label}`;
  const commit = onCommit ? () => onCommit(blockKey, set.key) : undefined;
  const numberStyle = [
    styles.number,
    { backgroundColor: set.warmup ? surfaces.sunken : 'transparent', borderColor: colors.hairline },
  ];
  const number = (
    <T variant="strong" muted={set.warmup}>
      {label}
    </T>
  );
  return (
    <View style={styles.row}>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={set.warmup ? 'Warm-up set' : `Working set ${label}`}
          accessibilityHint="Tap to switch warm-up, long press to delete"
          onPress={() => onChange(blockKey, set.key, { warmup: !set.warmup })}
          onLongPress={() => onRemove(blockKey, set.key)}
          hitSlop={4}
          style={numberStyle}
        >
          {number}
        </Pressable>
      ) : (
        <View
          accessibilityLabel={set.warmup ? 'Warm-up set' : `Working set ${label}`}
          style={numberStyle}
        >
          {number}
        </View>
      )}
      <T variant="caption" numberOfLines={1} style={{ flex: 1 }}>
        {previous ? `${prevWeight} × ${previous.reps}` : '—'}
      </T>
      <Cell
        width={COLUMN.weight}
        done={set.done}
        accessibilityLabel={`${setDesc}, weight in ${unit}`}
        keyboardType="decimal-pad"
        placeholder={weightPlaceholder}
        value={set.weight}
        onChangeText={(weight) => onChange(blockKey, set.key, { weight })}
        onEndEditing={commit}
      />
      <Cell
        width={COLUMN.reps}
        done={set.done}
        accessibilityLabel={`${setDesc}, reps`}
        keyboardType="number-pad"
        placeholder={repsPlaceholder}
        value={set.reps}
        // Some keyboards show a decimal point even on the number pad; reps are whole.
        onChangeText={(reps) => onChange(blockKey, set.key, { reps: reps.replace(/\D/g, '') })}
        onEndEditing={commit}
      />
      <Cell
        width={COLUMN.rpe}
        done={set.done}
        accessibilityLabel={`${setDesc}, rate of perceived exertion, optional`}
        keyboardType="decimal-pad"
        value={set.rpe}
        onChangeText={(rpe) => onChange(blockKey, set.key, { rpe })}
        onEndEditing={commit}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${setDesc} complete`}
        accessibilityState={{ checked: set.done }}
        onPress={() => onToggle(blockKey, set.key)}
        hitSlop={4}
        style={({ pressed }) => [
          styles.check,
          {
            backgroundColor: set.done ? colors.done : 'transparent',
            borderColor: set.done ? colors.done : colors.strong,
            transform: [{ scale: pressed ? 0.92 : 1 }],
          },
        ]}
      >
        <Check size={18} strokeWidth={3} color={set.done ? colors.canvas : colors.ink3} />
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  centered: { textAlign: 'center' },
  number: { width: COLUMN.number, minHeight: 40, borderRadius: RADIUS.sm, borderWidth: HAIRLINE, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: 40,
    borderWidth: HAIRLINE,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 4,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  check: { width: COLUMN.check, minHeight: 40, borderRadius: RADIUS.sm, borderWidth: HAIRLINE, alignItems: 'center', justifyContent: 'center' },
});
