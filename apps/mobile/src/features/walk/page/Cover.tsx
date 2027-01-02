/** The top of Walk: a day's steps with a badge that fills toward the goal, and the week from Monday to Sunday to choose a day from. */
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Badge } from '../../../components/Badge';
import { useCardWidth } from '../../../components/graph/GraphCard';
import { MaterialSymbol } from '../../../components/MaterialSymbol';
import { T } from '../../../components/ui';
import { formatNumber, weekdayShort } from '../../../lib/format';
import { haptics } from '../../../lib/haptics';
import { numberSize } from '../../../lib/nutritionView';
import { useTheme, useTint } from '../../../lib/theme';
import { mix, quietOn } from '../../../lib/tint';
import type { Tint } from '../../../lib/tint';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { againstGoal, dated, weekdayOf } from '../../../lib/walk/view';
import type { StepDay } from '../../../lib/walk/view';

const BADGE = 124;
const FIGURE = 62;
/** Words placed on a cover of fixed height may grow only this much. */
const GROWTH = 1.15;

/** The theme's color, or gray once the week's goal is done and nothing needs to push. */
export function useCoverTint(isCalm: boolean): Tint {
  const { colors } = useTheme();
  const tint = useTint();
  if (!isCalm) return tint;
  const stage = colors.raised === colors.canvas ? colors.stage : colors.raised;
  return { tone: colors.ink2, onTone: colors.canvas, stage, soft: mix(stage, colors.ink2, 0.22), onSoft: colors.ink2 };
}

export const Cover = memo(function Cover({
  dateKey,
  today,
  steps,
  goal,
  week,
  isCalm,
  isOff,
  onAllow,
  onGoal,
  onDay,
}: {
  /** The day on the cover. */
  dateKey: string;
  today: string;
  steps: number;
  goal: number;
  week: readonly StepDay[];
  isCalm: boolean;
  /** Nothing counts steps yet. */
  isOff: boolean;
  onAllow: () => void;
  onGoal: () => void;
  onDay: (dateKey: string) => void;
}) {
  const { colors } = useTheme();
  const tint = useCoverTint(isCalm && dateKey === today);
  const width = useCardWidth();
  const badge = Math.min(BADGE, Math.round(width * 0.36));
  const isToday = dateKey === today;
  const { percent, level, isFull, left } = againstGoal(steps, goal);
  const figure = formatNumber(steps);
  const size = numberSize(figure, width - badge - 44, FIGURE);
  const name = isToday ? `Today, ${weekdayOf(dateKey)}` : `${weekdayOf(dateKey)}, ${dated(dateKey)}`;
  const word = isFull ? 'steps, goal reached' : isCalm && isToday ? 'steps, week goal reached' : `steps, ${formatNumber(left)} ${isToday ? 'to go' : 'short'}`;
  const room = width - badge - 44;

  return (
    <View style={[styles.cover, { backgroundColor: tint.stage }]}>
      {isOff ? (
        <View style={styles.off}>
          <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={GROWTH} style={styles.offTitle}>
            Count your steps
          </T>
          <T numberOfLines={2} maxFontSizeMultiplier={GROWTH} color={tint.tone} style={styles.offText}>
            Your phone counts, this page shows them.
          </T>
          <Pressable accessibilityRole="button" accessibilityLabel="Allow step counter" onPress={onAllow} style={({ pressed }) => [styles.allow, { backgroundColor: tint.tone, opacity: pressed ? 0.8 : 1 }]}>
            <T maxFontSizeMultiplier={GROWTH} color={tint.onTone} style={styles.allowName}>
              Allow
            </T>
          </Pressable>
        </View>
      ) : (
        <>
          <View pointerEvents="none" style={[styles.words, { width: room }]}>
            <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tint.tone} style={styles.line}>
              {name}
            </T>
            <Text allowFontScaling={false} style={[styles.number, { color: colors.ink, fontSize: size, letterSpacing: -0.045 * size }]}>
              {figure}
            </Text>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={GROWTH} style={styles.word}>
              {word}
            </T>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Daily step target ${formatNumber(goal)}. Change`}
            onPress={onGoal}
            style={({ pressed }) => [styles.goal, { opacity: pressed ? 0.6 : 1 }]}
          >
            <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tint.tone} style={styles.line}>
              {`Goal ${formatNumber(goal)}`}
            </T>
            <MaterialSymbol name="edit" color={tint.tone} size={18} />
          </Pressable>
          <View accessible accessibilityRole="image" accessibilityLabel={`${percent}% of your goal`} style={styles.badge}>
            <Badge
              key={isFull ? 'sun' : 'clover'}
              shape={isFull ? 'sun' : 'clover'}
              size={badge}
              fill={tint.tone}
              ink={tint.onTone}
              empty={{ fill: tint.soft, ink: tint.onSoft }}
              level={level}
              label={`${percent}%`}
            />
          </View>
        </>
      )}
      <View style={styles.week}>
        {week.map((day) => (
          <Day key={day.dateKey} day={day} goal={goal} chosen={day.dateKey === dateKey} isOff={isOff} tint={tint} size={Math.min(42, Math.floor((width - 2 * SPACE.sm) / 7) - 4)} onPress={onDay} />
        ))}
      </View>
    </View>
  );
});

function Day({ day, goal, chosen, isOff, tint, size, onPress }: { day: StepDay; goal: number; chosen: boolean; isOff: boolean; tint: Tint; size: number; onPress: (dateKey: string) => void }) {
  const { colors } = useTheme();
  const { dateKey, steps, isAhead, isToday } = day;
  const { isFull, level } = againstGoal(steps ?? 0, goal);
  const name = weekdayShort(dateKey);
  const empty = { fill: tint.soft, ink: tint.onSoft };
  const isInert = isAhead || isOff;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${isToday ? 'Today' : `${weekdayOf(dateKey)}, ${dated(dateKey)}`}, ${isAhead ? 'not yet' : steps === null ? 'not counted' : `${formatNumber(steps)} steps${isFull ? ', goal reached' : ''}`}`}
      accessibilityState={{ selected: chosen, disabled: isInert }}
      disabled={isInert}
      onPress={() => {
        haptics.select();
        onPress(dateKey);
      }}
      style={({ pressed }) => [styles.day, { opacity: pressed ? 0.6 : 1 }]}
    >
      {/* Made anew with its shape, so a level never runs from one shape to the other. */}
      <Badge
        key={isFull ? 'sun' : 'clover'}
        shape={isFull ? 'sun' : 'clover'}
        size={size}
        ring={chosen ? colors.ink : undefined}
        fill={tint.tone}
        ink={tint.onTone}
        empty={empty}
        level={isInert ? 0 : level}
      />
      <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={chosen ? colors.ink : quietOn(tint.stage, colors)} style={[styles.weekday, { fontWeight: chosen ? '700' : '500' }]}>
        {name}
      </T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cover: {
    height: 262,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.xs,
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  words: { position: 'absolute', left: 20, top: 18 },
  line: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  number: { height: 64, lineHeight: 66, marginTop: 2, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false, textAlignVertical: 'center' },
  word: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  goal: { position: 'absolute', left: 20, top: 124, height: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { position: 'absolute', right: SPACE.lg, top: SPACE.lg },
  off: { position: 'absolute', left: 20, right: 20, top: 20, alignItems: 'flex-start' },
  offTitle: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.68 },
  offText: { marginTop: SPACE.xs, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  allow: { marginTop: SPACE.md, minHeight: 52, paddingHorizontal: 26, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  allowName: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  week: { position: 'absolute', left: SPACE.sm, right: SPACE.sm, bottom: 8, flexDirection: 'row' },
  day: { flex: 1, height: 74, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  weekday: { fontSize: 13, lineHeight: 16 },
});
