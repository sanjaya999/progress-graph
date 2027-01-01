/** Today's goals: one open at a time with its three answers and what each is worth, the rest one line each. */
import { STATUS_MOMENTUM_MULTIPLIER } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { useGoalLinks } from '../../lib/goalLinks';
import { nextOpen, openFirst } from '../../lib/goalList';
import { formatNumber } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';

const ANSWERS = [
  { status: 'done', word: 'Done' },
  { status: 'semi_done', word: 'Semi' },
  { status: 'not_done', word: 'Miss' },
] as const satisfies ReadonlyArray<{ status: RecordedCheckInStatus; word: string }>;

/** What an answer adds to the index. */
export const worth = (goal: Goal, status: RecordedCheckInStatus | undefined) =>
  status ? goal.weight * STATUS_MOMENTUM_MULTIPLIER[status] : 0;

/** Remount it with a new `key` to order the list again. */
export const TodayGoals = memo(function TodayGoals({
  goals,
  statuses,
  times,
  onSelect,
}: {
  goals: readonly Goal[];
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  /** When each goal reminds today, such as "9:00 PM". */
  times: ReadonlyMap<string, string>;
  /** Called with the tapped answer; the same one again means "clear". */
  onSelect: (goal: Goal, status: RecordedCheckInStatus) => void;
}) {
  // The order of the moment the list appeared, so an answer never moves a row.
  const [answered] = useState(() => new Set(statuses.keys()));
  const ordered = openFirst(goals, answered);
  /** Undefined until the first touch: the first goal without an answer is open. */
  const [chosen, setChosen] = useState<string | null | undefined>();
  const open = chosen === undefined ? nextOpen(ordered, statuses) : chosen;
  const links = useGoalLinks();

  const answer = (goal: Goal, status: RecordedCheckInStatus) => {
    // Clearing an answer keeps the goal open for another one.
    setChosen(statuses.get(goal.id) === status ? goal.id : nextOpen(ordered, statuses, goal.id));
    onSelect(goal, status);
  };

  return (
    <View>
      {ordered.map((goal) => {
        const status = statuses.get(goal.id);
        if (goal.id === open) return <OpenGoal key={goal.id} goal={goal} status={status} onAnswer={answer} />;
        const note =
          times.get(goal.id) ??
          (goal.cadence === 'weekly' ? 'This week' : goal.cadence === 'monthly' ? 'This month' : links.some((link) => link.goalId === goal.id) ? 'Auto' : '');
        return <ClosedGoal key={goal.id} goal={goal} status={status} note={note} onOpen={setChosen} />;
      })}
    </View>
  );
});

function OpenGoal({
  goal,
  status,
  onAnswer,
}: {
  goal: Goal;
  status: RecordedCheckInStatus | undefined;
  onAnswer: (goal: Goal, status: RecordedCheckInStatus) => void;
}) {
  const { colors, surfaces } = useTheme();
  const paint = {
    done: { rest: colors.stage, on: colors.primary, ink: colors.primary },
    semi_done: { rest: surfaces.sunken, on: colors.ink2, ink: colors.ink },
    not_done: { rest: colors.missStage, on: colors.miss, ink: colors.miss },
  };
  return (
    <View style={styles.open}>
      <T accessibilityRole="header" style={styles.title}>
        {goal.title}
      </T>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Status for ${goal.title}`} style={styles.answers}>
        {ANSWERS.map(({ status: value, word }) => {
          const on = status === value;
          const points = worth(goal, value);
          const ink = on ? colors.canvas : paint[value].ink;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={on ? `${word}, tap to clear` : word}
              accessibilityHint={`${formatNumber(points)} points`}
              onPress={() => onAnswer(goal, value)}
              style={({ pressed }) => [
                styles.answer,
                { backgroundColor: on ? paint[value].on : paint[value].rest, transform: [{ scale: pressed ? 0.97 : 1 }] },
              ]}
            >
              <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={ink} style={styles.word}>
                {word}
              </T>
              <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={ink} style={styles.word}>
                {points > 0 ? `+${formatNumber(points)}` : formatNumber(points)}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ClosedGoal({
  goal,
  status,
  note,
  onOpen,
}: {
  goal: Goal;
  status: RecordedCheckInStatus | undefined;
  note: string;
  onOpen: (goalId: string) => void;
}) {
  const { colors } = useTheme();
  const word = ANSWERS.find((answer) => answer.status === status)?.word;
  const sideInk = status === 'done' ? colors.primary : status === 'not_done' ? colors.miss : colors.ink2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[goal.title, word ?? note].filter(Boolean).join(', ')}
      accessibilityHint="Opens its answers"
      onPress={() => onOpen(goal.id)}
      android_ripple={{ color: colors.hairline }}
      style={styles.closed}
    >
      <T numberOfLines={2} color={status ? colors.ink2 : colors.ink} style={styles.name}>
        {goal.title}
      </T>
      <T numberOfLines={1} color={sideInk} style={styles.side}>
        {word ?? note}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  open: { paddingHorizontal: GUTTER, paddingTop: 10, paddingBottom: 14, gap: SPACE.md },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '500' },
  answers: { flexDirection: 'row', gap: SPACE.sm },
  answer: {
    flex: 1,
    height: 56,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  word: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  closed: {
    minHeight: 48,
    paddingHorizontal: GUTTER,
    paddingVertical: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  name: { flex: 1, fontSize: 16, lineHeight: 22 },
  side: { fontSize: 14, lineHeight: 20 },
});
