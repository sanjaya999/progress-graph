/** Done, Semi and Miss side by side, each with what it adds. The chosen one has a ring; tapped again it clears. */
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { AnswerIcon } from './AnswerIcon';
import { ANSWERS, worth } from './answers';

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
              { backgroundColor: fill, borderColor: on ? colors.ink : 'transparent', transform: [{ scale: pressed ? 0.97 : 1 }] },
            ]}
          >
            <AnswerIcon status={value} color={ink} size={19} />
            {/* The word gives way first on a narrow phone with large text. */}
            <T numberOfLines={1} maxFontSizeMultiplier={1.15} adjustsFontSizeToFit minimumFontScale={0.7} color={ink} style={[styles.word, styles.grow]}>
              {word}
            </T>
            <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={ink} style={styles.word}>
              {points > 0 ? `+${formatNumber(points)}` : formatNumber(points)}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', gap: SPACE.xs, paddingHorizontal: 10, paddingBottom: 10 },
  answer: {
    flex: 1,
    height: 56,
    paddingHorizontal: 10,
    borderRadius: RADIUS.answer,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  word: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  grow: { flex: 1 },
});
