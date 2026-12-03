import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Fragment, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Divider, Row, T } from '../components/ui';
import { planGoalList } from '../lib/goalList';
import { useTheme } from '../lib/theme';
import { GUTTER, SPACE } from '../lib/tokens';
import { GoalCheckInRow } from './GoalCheckInRow';

/**
 * A day's check-in rows. Long lists fold to the goals still open, behind a
 * "Show all" row. The order is fixed per `layoutKey`, so a tap never moves a row.
 */
export function GoalChecklist({
  goals,
  statuses,
  onSelect,
  past,
  layoutKey,
}: {
  goals: readonly Goal[];
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  onSelect: (goal: Goal, status: RecordedCheckInStatus) => void;
  past?: boolean;
  /** Changing it re-sorts the list with the statuses of that moment. */
  layoutKey: string;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot statuses only when layoutKey changes
  const answered = useMemo(() => new Set(statuses.keys()), [layoutKey]);
  const plan = planGoalList(goals, answered, expanded);
  const open = goals.filter((goal) => !statuses.has(goal.id)).length;
  const Chevron = expanded ? ChevronUp : ChevronDown;

  return (
    <View>
      {plan.rows.map((goal, index) => (
        <Fragment key={goal.id}>
          {index > 0 ? <Divider inset={GUTTER} /> : null}
          <GoalCheckInRow goal={goal} status={statuses.get(goal.id)} onSelect={onSelect} past={past} />
        </Fragment>
      ))}
      {plan.foldable ? (
        <>
          <Divider inset={GUTTER} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((value) => !value)}
            android_ripple={{ color: colors.hairline }}
            style={({ pressed }) => ({ paddingHorizontal: GUTTER, paddingVertical: SPACE.lg, opacity: pressed ? 0.6 : 1 })}
          >
            <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
              <T variant="strong">{expanded ? 'Show fewer' : `Show all ${goals.length} goals`}</T>
              <Row style={{ gap: SPACE.xs }}>
                <T variant="label">{open ? `${open} open` : 'All checked in'}</T>
                <Chevron size={18} color={colors.ink3} />
              </Row>
            </Row>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}
