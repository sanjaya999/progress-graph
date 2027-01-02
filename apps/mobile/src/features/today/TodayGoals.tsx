/** Today's goals: a tick on every open one, and one at a time unfolded with its three answers and what each is worth. */
import type { Collection, Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import { useGoalLinks } from '../../lib/goalLinks';
import { nextOpen, openFirst } from '../../lib/goalList';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { AnswerIcon } from '../goals/AnswerIcon';
import { AnswerRow } from '../goals/AnswerRow';
import { GoalBadge } from '../goals/GoalBadge';
import { GoalRow } from '../goals/GoalRow';
import { tallyOf, wordOf } from '../goals/answers';

/** Remount it with a new `key` to order the list again. */
export const TodayGoals = memo(function TodayGoals({
  goals,
  collections,
  statuses,
  times,
  onSelect,
}: {
  goals: readonly Goal[];
  /** Undefined while loading; the goals then wear the theme's color. */
  collections: readonly Collection[] | undefined;
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  /** When each goal reminds today, such as "9:00 PM". */
  times: ReadonlyMap<string, string>;
  /** Called with the tapped answer; the same one again means "clear". */
  onSelect: (goal: Goal, status: RecordedCheckInStatus) => void;
}) {
  const { colors } = useTheme();
  // The order of the moment the list appeared, so an answer never moves a row.
  const [answered] = useState(() => new Set(statuses.keys()));
  const ordered = openFirst(goals, answered);
  /** Undefined until the first touch: the first goal without an answer is open. */
  const [chosen, setChosen] = useState<string | null | undefined>();
  const open = chosen === undefined ? nextOpen(ordered, statuses) : chosen;
  const links = useGoalLinks();
  const groups = useMemo(() => new Map((collections ?? []).map((collection) => [collection.id, collection])), [collections]);
  const { done, score } = tallyOf(goals, statuses);

  const answer = (goal: Goal, status: RecordedCheckInStatus) => {
    // Clearing an answer keeps the goal open for another one.
    setChosen(statuses.get(goal.id) === status ? goal.id : nextOpen(ordered, statuses, goal.id));
    onSelect(goal, status);
  };

  return (
    <View>
      <View style={styles.heading}>
        <T accessibilityRole="header" style={styles.title}>
          Goals
        </T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.tally}>
          <T maxFontSizeMultiplier={1.3} style={[styles.tally, styles.bold]}>{`${done} of ${goals.length} done`}</T>
          {score === null ? '' : `, ${Math.round(score)}%`}
        </T>
      </View>
      <TonalGroup>
        {ordered.map((goal) => {
          const status = statuses.get(goal.id);
          const collection = groups.get(goal.collectionId ?? '');
          const when =
            times.get(goal.id) ??
            (goal.cadence === 'weekly' ? 'This week' : goal.cadence === 'monthly' ? 'This month' : links.some((link) => link.goalId === goal.id) ? 'Auto' : '');
          const word = wordOf(status);
          const unfolded = goal.id === open;
          return (
            <View key={goal.id}>
              <GoalRow
                badge={<GoalBadge goal={goal} color={collection?.color} status={status} />}
                title={goal.title}
                sub={[collection?.name, when].filter(Boolean).join(', ')}
                label={[goal.title, word ?? when].filter(Boolean).join(', ')}
                hint={unfolded ? 'Closes its answers' : 'Opens its answers'}
                expanded={unfolded}
                onPress={() => setChosen(unfolded ? null : goal.id)}
                right={
                  word ? (
                    <T numberOfLines={1} color={status === 'done' ? colors.primary : status === 'not_done' ? colors.miss : colors.ink2} style={styles.word}>
                      {word}
                    </T>
                  ) : (
                    <Tick title={goal.title} onPress={() => answer(goal, 'done')} />
                  )
                }
              />
              {unfolded ? <AnswerRow goal={goal} status={status} onAnswer={answer} /> : null}
            </View>
          );
        })}
      </TonalGroup>
    </View>
  );
});

/** Done in one tap. */
function Tick({ title, onPress }: { title: string; onPress: () => void }) {
  const { colors } = useTheme();
  const { fill, ink } = quietLook(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}: done`}
      onPress={onPress}
      style={({ pressed }) => [styles.tick, { backgroundColor: fill, opacity: pressed ? 0.6 : 1 }]}
    >
      <AnswerIcon status="done" color={ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  tally: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  bold: { fontWeight: '700' },
  word: { paddingRight: 18, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  tick: { width: 50, height: 50, marginRight: 10, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
