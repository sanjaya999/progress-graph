/** The goals of one repeat: rows that open the form, one-day goals under their day, and what is over folded away. */
import { oneDayGroups, repeatOf } from '@progress-graph/core';
import type { Collection, RecordedCheckInStatus, Repeat } from '@progress-graph/core';
import { Fragment, memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MaterialSymbol } from '../../components/MaterialSymbol';
import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import type { ServerGoal, ServerReminder } from '../../lib/api';
import { timeLabel } from '../../lib/format';
import { useGoalLinks } from '../../lib/goalLinks';
import { haptics } from '../../lib/haptics';
import { archivedGoals, emptyText, goingGoals } from '../../lib/plansView';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { sourceWords } from '../AutoGoalPicker';
import { AnswerIcon } from '../goals/AnswerIcon';
import { AnswerRow } from '../goals/AnswerRow';
import { GoalBadge } from '../goals/GoalBadge';
import { GoalRow } from '../goals/GoalRow';
import { wordOf } from '../goals/answers';

export const PlanPane = memo(function PlanPane({
  repeat,
  goals,
  collections,
  selected,
  reminders,
  statuses,
  today,
  onEdit,
  onAnswer,
}: {
  repeat: Repeat;
  /** Every goal, archived ones too. */
  goals: readonly ServerGoal[];
  collections: readonly Collection[] | undefined;
  /** The collection in front; undefined for all. */
  selected: string | undefined;
  reminders: readonly ServerReminder[];
  statuses: ReadonlyMap<string, RecordedCheckInStatus>;
  today: string;
  onEdit: (goal: ServerGoal) => void;
  onAnswer: (goal: ServerGoal, status: RecordedCheckInStatus) => void;
}) {
  const { colors } = useTheme();
  const links = useGoalLinks();
  const [showOld, setShowOld] = useState(false);
  /** The one-day goal whose answers are open. */
  const [answering, setAnswering] = useState<string | null>(null);

  const going = goingGoals(goals, today, selected).filter((goal) => repeatOf(goal) === repeat);
  const days = oneDayGroups(repeat === 'once' ? goals.filter((goal) => !selected || goal.collectionId === selected) : [], today);
  const archived = archivedGoals(goals, repeat, selected);
  const oldCount = repeat === 'once' ? days.past.reduce((sum, day) => sum + day.goals.length, 0) : archived.length;
  const collectionOf = (goal: ServerGoal) => collections?.find((collection) => collection.id === goal.collectionId);

  const row = (goal: ServerGoal) => {
    const collection = collectionOf(goal);
    const link = links.find((candidate) => candidate.goalId === goal.id);
    const reminder = reminders.find((candidate) => candidate.goalId === goal.id && candidate.enabled);
    const time = reminder && !goal.archivedAt ? timeLabel(reminder.timeOfDay) : null;
    const over = Boolean(goal.archivedAt);
    return (
      <GoalRow
        key={goal.id}
        badge={<GoalBadge goal={goal} color={collection?.color} strong over={over} />}
        title={goal.title}
        // In front of a collection its name would repeat on every row.
        sub={[selected ? null : collection?.name, link ? sourceWords(link) : null].filter(Boolean).join(' · ')}
        muted={over}
        label={`Edit ${goal.title}`}
        hint={time ? `Reminds at ${time}` : undefined}
        onPress={() => onEdit(goal)}
        right={
          time ? (
            <View style={styles.time}>
              <MaterialSymbol name="notifications" color={colors.ink2} size={17} />
              <T maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.small}>
                {time}
              </T>
            </View>
          ) : null
        }
      />
    );
  };

  /** A one-day goal: the line edits it, and the button at the right opens its answers. */
  const dayRow = (goal: ServerGoal) => {
    const collection = collectionOf(goal);
    const reminder = reminders.find((candidate) => candidate.goalId === goal.id && candidate.enabled);
    const past = goal.onDate! < today;
    const status = statuses.get(goal.id);
    // Left without an answer, it counts as missed once its day is over.
    const shown = status ?? (past ? 'not_done' : undefined);
    const open = answering === goal.id;
    const word = wordOf(shown);
    const ink = shown === 'done' ? (past ? colors.done : colors.primary) : shown === 'not_done' ? colors.miss : colors.ink2;
    const quiet = quietLook(colors);
    return (
      <View key={goal.id}>
        <GoalRow
          badge={<GoalBadge goal={goal} color={collection?.color} strong status={shown} over={past} />}
          title={goal.title}
          sub={[selected ? null : collection?.name, reminder && !past ? timeLabel(reminder.timeOfDay) : null].filter(Boolean).join(', ')}
          muted={past}
          label={`Edit ${goal.title}`}
          onPress={() => onEdit(goal)}
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Answer ${goal.title}${word ? `, ${word}` : ''}`}
              accessibilityState={{ expanded: open }}
              onPress={() => {
                haptics.select();
                setAnswering(open ? null : goal.id);
              }}
              style={({ pressed }) => [styles.answer, !word && { backgroundColor: quiet.fill }, { opacity: pressed ? 0.6 : 1 }]}
            >
              {word ? (
                <T maxFontSizeMultiplier={1.2} color={ink} style={styles.word}>
                  {word}
                </T>
              ) : (
                <AnswerIcon status="done" color={quiet.ink} />
              )}
            </Pressable>
          }
        />
        {open ? (
          <AnswerRow
            goal={goal}
            status={status}
            onAnswer={(answered, next) => {
              if (status !== next) setAnswering(null);
              onAnswer(answered, next);
            }}
          />
        ) : null}
      </View>
    );
  };

  const day = ({ dateKey, label, goals: list }: (typeof days.upcoming)[number]) => (
    <Fragment key={dateKey}>
      <T accessibilityRole="header" color={colors.ink2} style={styles.day}>
        {label}
      </T>
      <TonalGroup>{list.map(dayRow)}</TonalGroup>
    </Fragment>
  );

  const name = collections?.find((collection) => collection.id === selected)?.name;
  return (
    <View style={styles.pane}>
      {going.length === 0 ? (
        <T color={colors.ink2} style={styles.empty}>
          {emptyText(repeat, name)}
        </T>
      ) : repeat === 'once' ? (
        days.upcoming.map(day)
      ) : (
        <TonalGroup>{going.map(row)}</TonalGroup>
      )}
      {oldCount > 0 ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showOld }}
            onPress={() => setShowOld(!showOld)}
            style={({ pressed }) => [styles.fold, { opacity: pressed ? 0.6 : 1 }]}
          >
            <T color={colors.ink2} style={styles.small}>
              {`${repeat === 'once' ? 'Past' : 'Archived'} ${oldCount}`}
            </T>
            <View style={showOld && styles.turned}>
              <MaterialSymbol name="expandMore" color={colors.ink2} size={20} />
            </View>
          </Pressable>
          {!showOld ? null : repeat === 'once' ? days.past.map(day) : <TonalGroup>{archived.map(row)}</TonalGroup>}
        </>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  pane: { paddingTop: 2 },
  empty: { paddingVertical: 40, paddingHorizontal: GUTTER, fontSize: 16, lineHeight: 24, textAlign: 'center' },
  day: { paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  time: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, paddingRight: 18 },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  answer: { minWidth: 50, height: 50, marginRight: 10, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  word: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  fold: { minHeight: 48, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: SPACE.xs, marginTop: 9, paddingHorizontal: GUTTER },
  turned: { transform: [{ rotate: '180deg' }] },
});
