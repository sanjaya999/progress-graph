/** Today's split on its own color: what it is, how much is done, and the week as shapes. */
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '../../components/Badge';
import { useCardWidth } from '../../components/graph/GraphCard';
import { T } from '../../components/ui';
import type { WeekDay } from '../../lib/gymView';
import { levelOf } from '../../lib/shapes';
import { useTheme } from '../../lib/theme';
import { mix, tintOf } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { WEEKDAY_NAMES, weekdayOf } from '../../lib/workoutSchedule';

const HEIGHT = 258;
const BADGE = 120;
const SHAPE = 42;
/** What is left of a split's color on a day that is still to come. */
const AHEAD = 0.2;
const REST = 0.1;
const SIDE = 20;

export const Cover = memo(function Cover({
  today,
  name,
  sub,
  tint,
  sets = null,
  week,
  onWeek,
}: {
  today: string;
  name: string;
  sub: string;
  tint: Tint;
  /** Left out on a rest day. */
  sets?: { done: number; total: number } | null;
  /** Empty while there is no plan. */
  week: readonly WeekDay[];
  onWeek: () => void;
}) {
  const { colors } = useTheme();
  const width = useCardWidth();
  const badge = width < 320 ? 104 : BADGE;
  const shown = sets && sets.total > 0 ? sets : null;
  const label = shown ? `${shown.done}/${shown.total}` : '';
  const room = { right: shown ? badge + SPACE.lg + SPACE.sm : SIDE };
  return (
    <View style={[styles.cover, { backgroundColor: tint.stage }]}>
      <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.tone} style={[styles.small, styles.day, room]}>
        {`Today, ${WEEKDAY_NAMES[weekdayOf(today)]}`}
      </T>
      <T
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.45}
        allowFontScaling={false}
        color={colors.ink}
        style={[styles.name, room]}
      >
        {name}
      </T>
      <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.tone} style={[styles.small, styles.sub, room]}>
        {sub}
      </T>
      {shown ? (
        <View accessible accessibilityRole="image" accessibilityLabel={`${shown.done} of ${shown.total} sets done`} style={styles.badge}>
          <Badge
            shape={shown.done === shown.total ? 'sun' : 'clover'}
            size={badge}
            fill={tint.tone}
            ink={tint.onTone}
            empty={{ fill: tint.soft, ink: tint.onSoft }}
            level={levelOf(shown.done, shown.total)}
            label={label}
            type={(label.length > 5 ? 0.24 : 0.29) * badge}
          />
        </View>
      ) : null}
      {week.length ? <Week week={week} stage={tint} width={width} onPress={onWeek} /> : null}
    </View>
  );
});

const STATE_WORD = { trained: ', done', open: '', rest: '' } as const;

function Week({ week, stage: { stage }, width, onPress }: { week: readonly WeekDay[]; stage: Tint; width: number; onPress: () => void }) {
  const { colors, mode } = useTheme();
  const size = Math.min(SHAPE, Math.floor((width - 2 * SPACE.sm) / week.length) - 2);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Weekly schedule: ${week.map((day) => `${WEEKDAY_NAMES[day.weekday]} ${day.name}${STATE_WORD[day.state]}`).join(', ')}`}
      accessibilityHint="Edit your weekly schedule"
      onPress={onPress}
      style={({ pressed }) => [styles.week, { opacity: pressed ? 0.6 : 1 }]}
    >
      {week.map((day) => {
        const own = tintOf(mode, day.color, colors);
        const look =
          day.state === 'trained'
            ? { shape: 'sun', fill: own.tone, ink: own.onTone } as const
            : day.state === 'open'
              ? { shape: 'clover', fill: mix(stage, own.tone, AHEAD), ink: own.onSoft } as const
              : { shape: 'circle', fill: mix(stage, colors.ink, REST), ink: colors.ink2 } as const;
        return (
          <View key={day.dateKey} style={styles.weekday}>
            <Badge {...look} size={size} label={WEEKDAY_NAMES[day.weekday][0]} type={15} ring={day.isToday ? colors.ink : undefined} />
            <T
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              color={day.isToday ? colors.ink : colors.ink2}
              style={[styles.weekName, { fontWeight: day.isToday ? '700' : '500' }]}
            >
              {day.name}
            </T>
          </View>
        );
      })}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cover: { height: HEIGHT, marginHorizontal: SPACE.lg, marginTop: SPACE.xs, borderRadius: RADIUS.ribbon, overflow: 'hidden' },
  small: { position: 'absolute', left: SIDE, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  day: { top: 20 },
  name: { position: 'absolute', left: SIDE, top: 42, height: 52, fontSize: 46, lineHeight: 52, fontWeight: '700', letterSpacing: -0.9 },
  sub: { top: 98 },
  badge: { position: 'absolute', right: SPACE.lg, top: 14 },
  week: { position: 'absolute', left: SPACE.sm, right: SPACE.sm, bottom: 10, height: 92, flexDirection: 'row', alignItems: 'center' },
  weekday: { flex: 1, alignItems: 'center', gap: 5 },
  weekName: { maxWidth: 48, fontSize: 13, lineHeight: 16 },
});
