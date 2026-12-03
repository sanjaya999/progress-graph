import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { Check, Contrast, X } from 'lucide-react-native';
import { memo } from 'react';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T, segmentStyles } from '../components/ui';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../lib/tokens';

const CADENCE_LABEL = { daily: 'Daily', weekly: 'This week', monthly: 'This month' } as const;
const PAST_CADENCE_LABEL = { daily: 'Daily', weekly: 'That week', monthly: 'That month' } as const;

const OPTIONS = [
  { value: 'done', label: 'Done', icon: Check },
  { value: 'semi_done', label: 'Semi', icon: Contrast },
  { value: 'not_done', label: 'Miss', icon: X },
] as const;

/** A flat sunken chip; heavy goals (8 and up) fill with primary, so they stand out without color. */
export function WeightBadge({ weight }: { weight: number }) {
  const { colors, surfaces } = useTheme();
  const heavy = weight >= 8;
  return (
    <View
      accessibilityLabel={`Weight ${weight} of 10`}
      style={[styles.badge, { backgroundColor: heavy ? surfaces.primary : surfaces.sunken }]}
    >
      <T variant="caption" color={heavy ? colors.onPrimary : colors.ink} style={{ fontWeight: '700' }}>
        {`W${weight}`}
      </T>
    </View>
  );
}

/**
 * One line per goal with Done / Semi / Miss in the same segmented track as kg | lb, so a long
 * list stays scannable. Memoized: pass stable callbacks so one check-in redraws only its own row.
 */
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

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole={onEdit ? 'button' : undefined}
        accessibilityLabel={onEdit ? `Edit ${goal.title}` : undefined}
        disabled={!onEdit}
        onPress={() => onEdit?.(goal)}
        style={({ pressed }) => [styles.identity, { opacity: pressed ? 0.6 : 1 }]}
      >
        <WeightBadge weight={goal.weight} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={2}>
            {goal.title}
          </T>
          <T variant="caption" numberOfLines={1}>
            {`${(past ? PAST_CADENCE_LABEL : CADENCE_LABEL)[goal.cadence]} · ${goal.category}`}
          </T>
        </View>
      </Pressable>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={`Status for ${goal.title}`}
        style={[segmentStyles.track, { backgroundColor: surfaces.sunken }]}
      >
        {OPTIONS.map(({ value, label, icon: Icon }) => {
          const selected = status === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${label}${selected ? ', tap to clear' : ''}`}
              hitSlop={{ top: SPACE.sm, bottom: SPACE.sm }}
              onPress={() => onSelect(goal, value)}
              style={({ pressed }) => [
                segmentStyles.segment,
                styles.choice,
                selected && { backgroundColor: surfaces.primary },
                { opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <Icon size={18} color={selected ? colors.onPrimary : colors.ink2} strokeWidth={selected ? 2.6 : 2.2} />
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
  badge: { width: 42, height: 28, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  choice: { width: CONTROL.iconButton },
});
