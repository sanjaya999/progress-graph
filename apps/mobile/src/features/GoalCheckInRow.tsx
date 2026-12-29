import { PRIORITY_LABEL, priorityOfWeight } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { Check, Contrast, X } from 'lucide-react-native';
import { memo } from 'react';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T, segmentStyles } from '../components/ui';
import { useGoalLinks } from '../lib/goalLinks';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../lib/tokens';

const CADENCE_LABEL = { daily: 'Daily', weekly: 'This week', monthly: 'This month' } as const;

const OPTIONS = [
  { value: 'done', label: 'Done', icon: Check },
  { value: 'semi_done', label: 'Semi', icon: Contrast },
  { value: 'not_done', label: 'Miss', icon: X },
] as const;

/** High fills with primary and Low is a flat sunken chip, so they stand out without color. Medium shows nothing. */
export function PriorityBadge({ weight }: { weight: number }) {
  const { colors, surfaces } = useTheme();
  const priority = priorityOfWeight(weight);
  if (priority === 'medium') return null;
  const high = priority === 'high';
  return (
    <View
      accessibilityLabel={`${PRIORITY_LABEL[priority]} priority`}
      style={[styles.badge, { backgroundColor: high ? surfaces.primary : surfaces.sunken }]}
    >
      <T variant="caption" color={high ? colors.onPrimary : colors.ink2} style={{ fontWeight: '700' }}>
        {PRIORITY_LABEL[priority]}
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
  detail,
}: {
  goal: G;
  status: RecordedCheckInStatus | undefined;
  /** Called with the tapped status; the same status again means "clear". */
  onSelect: (goal: G, status: RecordedCheckInStatus) => void;
  onEdit?: (goal: G) => void;
  /** Added to the caption, such as a reminder's time. */
  detail?: string;
}) {
  const { colors, surfaces } = useTheme();
  const auto = useGoalLinks().some((link) => link.goalId === goal.id);

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole={onEdit ? 'button' : undefined}
        accessibilityLabel={onEdit ? `Edit ${goal.title}` : undefined}
        disabled={!onEdit}
        onPress={() => onEdit?.(goal)}
        style={({ pressed }) => [styles.identity, { opacity: pressed ? 0.6 : 1 }]}
      >
        <PriorityBadge weight={goal.weight} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={2}>
            {goal.title}
          </T>
          <T variant="caption" numberOfLines={1}>
            {`${auto ? 'Auto · ' : ''}${goal.onDate ? 'Once' : CADENCE_LABEL[goal.cadence]} · ${goal.category}${detail ? ` · ${detail}` : ''}`}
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
  detail?: string;
}) => ReactElement;

const styles = StyleSheet.create({
  badge: { width: 42, height: 28, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md },
  identity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  choice: { width: CONTROL.iconButton },
});
