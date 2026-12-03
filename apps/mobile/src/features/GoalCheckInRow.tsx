import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { Check, ChevronRight, Contrast, X } from 'lucide-react-native';
import { memo } from 'react';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GUTTER, T } from '../components/ui';
import { useTheme } from '../lib/theme';

const CADENCE_LABEL = { daily: 'Daily', weekly: 'This week', monthly: 'This month' } as const;
const PAST_CADENCE_LABEL = { daily: 'Daily', weekly: 'That week', monthly: 'That month' } as const;

/** Heavy goals (8 and up) invert to solid ink, so they stand out without color. */
export function WeightBadge({ weight }: { weight: number }) {
  const { colors, surfaces } = useTheme();
  const heavy = weight >= 8;
  return (
    <View
      accessibilityLabel={`Weight ${weight} of 10`}
      style={[
        styles.badge,
        {
          borderColor: heavy ? surfaces.primary : colors.strong,
          backgroundColor: heavy ? surfaces.primary : 'transparent',
        },
      ]}
    >
      <T variant="caption" color={heavy ? colors.onPrimary : colors.ink} style={{ fontWeight: '700' }}>
        {`W${weight}`}
      </T>
    </View>
  );
}

/** Memoized: pass stable callbacks so one check-in redraws only its own row. */
export const GoalCheckInRow = memo(function GoalCheckInRow<G extends Goal>({
  goal,
  status,
  onSelect,
  onEdit,
  past,
}: {
  goal: G;
  status: RecordedCheckInStatus | undefined;
  /** Viewing an earlier date. */
  past?: boolean;
  /** Called with the tapped status; the same status again means "clear". */
  onSelect: (goal: G, status: RecordedCheckInStatus) => void;
  onEdit?: (goal: G) => void;
}) {
  const { colors, surfaces } = useTheme();
  const options = [
    { value: 'done', label: 'Done', icon: Check, ink: colors.done, wash: colors.doneSoft },
    { value: 'semi_done', label: 'Semi', icon: Contrast, ink: colors.semi, wash: colors.semiSoft },
    { value: 'not_done', label: 'Miss', icon: X, ink: colors.miss, wash: colors.missSoft },
  ] as const;

  return (
    <View style={{ paddingHorizontal: GUTTER, paddingVertical: 14, gap: 12 }}>
      <Pressable
        accessibilityRole={onEdit ? 'button' : undefined}
        accessibilityLabel={onEdit ? `Edit ${goal.title}` : undefined}
        disabled={!onEdit}
        onPress={() => onEdit?.(goal)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.6 : 1 })}
      >
        <WeightBadge weight={goal.weight} />
        <View style={{ flex: 1 }}>
          <T variant="strong">{goal.title}</T>
          <T variant="caption">{`${(past ? PAST_CADENCE_LABEL : CADENCE_LABEL)[goal.cadence]} · ${goal.category}`}</T>
        </View>
        {onEdit ? <ChevronRight size={18} color={colors.ink3} /> : null}
      </Pressable>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={`Status for ${goal.title}`}
        style={[styles.track, { backgroundColor: surfaces.sunken }]}
      >
        {options.map(({ value, label, icon: Icon, ink, wash }) => {
          const selected = status === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${label}${selected ? ', tap to clear' : ''}`}
              onPress={() => onSelect(goal, value)}
              style={({ pressed }) => [
                styles.segment,
                selected && { backgroundColor: wash, borderColor: ink, elevation: 2 },
                { transform: [{ scale: pressed ? 0.95 : 1 }] },
              ]}
            >
              <Icon size={15} color={selected ? ink : colors.ink3} strokeWidth={2.6} />
              <T variant="label" color={selected ? ink : colors.ink2} style={{ fontWeight: selected ? '700' : '500' }}>
                {label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}) as <G extends Goal>(props: {
  goal: G;
  status: RecordedCheckInStatus | undefined;
  onSelect: (goal: G, status: RecordedCheckInStatus) => void;
  onEdit?: (goal: G) => void;
  past?: boolean;
}) => ReactElement;

const styles = StyleSheet.create({
  badge: { width: 42, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  track: { flexDirection: 'row', borderRadius: 999, padding: 3, gap: 3 },
  segment: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'transparent',
  },
});
