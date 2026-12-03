import type { WeightUnit } from '@progress-graph/core';
import { Check } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import type { DraftSet } from './draft';
import { SetTray } from './SetTray';
import { weightNumber } from './shared';

export interface PreviousSet {
  weightKg: number;
  reps: number;
}

const COLUMN = { number: 30, weight: 64, reps: 48, rpe: 44, check: 40 };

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

/** A value that opens the slider tray; exact numbers are typed there. */
function ValuePill({
  width,
  done,
  open,
  value,
  placeholder,
  accessibilityLabel,
  onPress,
}: {
  width: number;
  done: boolean;
  open: boolean;
  value: string;
  placeholder: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: value || 'empty' }}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [
        styles.input,
        styles.pill,
        { width, borderColor: open ? colors.ink : done ? 'transparent' : colors.strong },
        done && { backgroundColor: colors.sunken },
        { transform: [{ scale: pressed ? 0.96 : 1 }] },
      ]}
    >
      <T numberOfLines={1} adjustsFontSizeToFit color={value ? colors.ink : colors.ink3} style={styles.value}>
        {value || placeholder || '—'}
      </T>
    </Pressable>
  );
}

export const SetRow = memo(function SetRow({
  blockKey,
  set,
  label,
  previous,
  unit,
  expanded,
  suggestedWeight,
  suggestedReps,
  onChange,
  onToggle,
  onRemove,
  onToggleTray,
}: {
  blockKey: string;
  set: DraftSet;
  /** Working-set number, or "W". */
  label: string;
  /** The matching set from the last session. */
  previous: PreviousSet | undefined;
  unit: WeightUnit;
  /** Whether the slider tray is open under this set. */
  expanded: boolean;
  /** What ticking an empty set would adopt. */
  suggestedWeight: string;
  suggestedReps: string;
  onChange: (blockKey: string, setKey: string, patch: Partial<DraftSet>) => void;
  onToggle: (blockKey: string, setKey: string) => void;
  onRemove: (blockKey: string, setKey: string) => void;
  onToggleTray: (setKey: string) => void;
}) {
  const { colors, mode } = useTheme();
  const prevWeight = previous ? weightNumber(previous.weightKg, unit) : undefined;
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={set.warmup ? 'Warm-up set' : `Working set ${label}`}
          accessibilityHint="Tap to switch warm-up, long press to delete"
          onPress={() => onChange(blockKey, set.key, { warmup: !set.warmup })}
          onLongPress={() => onRemove(blockKey, set.key)}
          hitSlop={4}
          style={[styles.number, { backgroundColor: set.warmup ? colors.sunken : 'transparent', borderColor: colors.hairline }]}
        >
          <T variant="strong" muted={set.warmup}>
            {label}
          </T>
        </Pressable>
        <T variant="caption" numberOfLines={1} style={{ flex: 1 }}>
          {previous ? `${prevWeight} × ${previous.reps}` : '—'}
        </T>
        <ValuePill
          width={COLUMN.weight}
          done={set.done}
          open={expanded}
          accessibilityLabel={`Weight in ${unit}`}
          value={set.weight}
          placeholder={suggestedWeight}
          onPress={() => onToggleTray(set.key)}
        />
        <ValuePill
          width={COLUMN.reps}
          done={set.done}
          open={expanded}
          accessibilityLabel="Reps"
          value={set.reps}
          placeholder={suggestedReps}
          onPress={() => onToggleTray(set.key)}
        />
        <TextInput
          accessibilityLabel="Rate of perceived exertion, optional"
          keyboardType="decimal-pad"
          keyboardAppearance={mode}
          placeholderTextColor={colors.ink3}
          selectionColor={colors.ink}
          cursorColor={colors.ink}
          selectTextOnFocus
          maxLength={7}
          value={set.rpe}
          onChangeText={(rpe) => onChange(blockKey, set.key, { rpe })}
          style={[
            styles.input,
            { width: COLUMN.rpe, color: colors.ink, borderColor: set.done ? 'transparent' : colors.strong },
            set.done && { backgroundColor: colors.sunken },
          ]}
        />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="Set complete"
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
      {expanded ? (
        <SetTray
          unit={unit}
          weight={set.weight}
          reps={set.reps}
          suggestedWeight={suggestedWeight}
          suggestedReps={suggestedReps}
          onWeight={(weight) => onChange(blockKey, set.key, { weight })}
          onReps={(reps) => onChange(blockKey, set.key, { reps })}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  centered: { textAlign: 'center' },
  number: { width: COLUMN.number, height: 40, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: {
    height: 40,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 0,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  pill: { alignItems: 'center', justifyContent: 'center' },
  value: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  check: { width: COLUMN.check, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
