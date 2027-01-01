/** Done, Semi and Miss side by side, each with what it adds. The chosen one has a ring; tapped again it clears. */
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T } from '../../components/ui';
import { answerRoom } from '../../lib/answerRoom';
import { formatNumber } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { AnswerIcon } from './AnswerIcon';
import { ANSWERS, worth } from './answers';

/** Between the answers and the edge of their row. */
const INSET = 10;

export function AnswerRow<G extends Goal>({
  goal,
  status,
  onAnswer,
}: {
  goal: G;
  status: RecordedCheckInStatus | undefined;
  onAnswer: (goal: G, status: RecordedCheckInStatus) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const row = useWindowDimensions().width - insets.left - insets.right - 2 * SPACE.lg - 2 * INSET;
  const { padding, scale, growth } = answerRoom(row, SPACE.xs, 1 + String(goal.weight).length);
  const type = { fontSize: 15 * scale, lineHeight: 21 };
  const paint = {
    done: { fill: colors.primary, ink: colors.onPrimary },
    semi_done: quietLook(colors),
    not_done: { fill: colors.missStage, ink: colors.miss },
  };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={`Status for ${goal.title}`} style={styles.answers}>
      {ANSWERS.map(({ status: value, word }) => {
        const on = status === value;
        const points = worth(goal, value);
        const { fill, ink } = paint[value];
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
              { paddingHorizontal: padding, gap: 6 * scale, backgroundColor: fill, borderColor: on ? colors.ink : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }] },
            ]}
          >
            <AnswerIcon status={value} color={ink} size={19 * scale} />
            <T numberOfLines={1} maxFontSizeMultiplier={growth} color={ink} style={[styles.word, type, styles.grow]}>
              {word}
            </T>
            <T numberOfLines={1} maxFontSizeMultiplier={growth} color={ink} style={[styles.word, type]}>
              {points > 0 ? `+${formatNumber(points)}` : formatNumber(points)}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', gap: SPACE.xs, paddingHorizontal: INSET, paddingBottom: INSET },
  answer: {
    flex: 1,
    height: 56,
    borderRadius: RADIUS.answer,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  word: { fontWeight: '700' },
  grow: { flex: 1 },
});
