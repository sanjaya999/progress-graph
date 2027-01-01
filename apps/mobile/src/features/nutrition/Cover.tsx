/** The green cover: calories left of the day, a badge that fills, and the week as shapes to go to another day. */
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { useCardWidth } from '../../components/graph/GraphCard';
import { MaterialSymbol } from '../../components/MaterialSymbol';
import { T } from '../../components/ui';
import { dateLabel, formatNumber, fullDate, weekdayShort } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { FOOD, against, faintOn, numberSize } from '../../lib/nutritionView';
import type { WeekDay } from '../../lib/nutritionView';
import { SHAPES, SHAPE_BOX } from '../../lib/shapes';
import { useTheme, useTint } from '../../lib/theme';
import { quietOn } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';

const BADGE = 124;
const FIGURE = 62;
/** The ring of the chosen day, in the shape's own box of 100, and how much smaller the shape is to make room for it. */
const RING = 7;
const INSIDE = 0.92;
/** Words placed on a cover of fixed height may grow only this much. */
const GROWTH = 1.15;

export const Cover = memo(function Cover({
  dateKey,
  today,
  eaten,
  goal,
  week,
  onPickDate,
  onTargets,
  onDay,
}: {
  dateKey: string;
  today: string;
  /** Calories of the day; undefined while they are not known. */
  eaten: number | undefined;
  goal: number | undefined;
  week: readonly WeekDay[];
  onPickDate: () => void;
  /** Absent while the targets are not loaded. */
  onTargets?: () => void;
  onDay: (dateKey: string) => void;
}) {
  const { colors } = useTheme();
  const tint = useTint(FOOD);
  const width = useCardWidth();
  const badge = Math.min(BADGE, Math.round(width * 0.36));
  const known = eaten !== undefined && goal !== undefined;
  const { gap, over, level, percent, full } = against(eaten ?? 0, goal ?? 0);
  const ink = known && over ? colors.miss : colors.ink;
  const figure = known ? formatNumber(gap) : '—';
  const size = numberSize(figure, width - badge - 44, FIGURE);
  const year = dateKey.slice(0, 4) === today.slice(0, 4) ? '' : `, ${dateKey.slice(0, 4)}`;
  const name = dateKey === today ? `Today, ${fullDate(dateKey).split(',')[0]}` : `${fullDate(dateKey)}${year}`;

  return (
    <View style={[styles.cover, { backgroundColor: tint.stage }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. Choose another day`}
        onPress={onPickDate}
        style={({ pressed }) => [styles.date, { opacity: pressed ? 0.6 : 1 }]}
      >
        <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tint.tone} style={styles.line}>
          {name}
        </T>
        <MaterialSymbol name="expandMore" color={tint.tone} size={20} />
      </Pressable>
      <View pointerEvents="none" style={styles.figure}>
        <Text allowFontScaling={false} style={[styles.number, { color: ink, fontSize: size, letterSpacing: -0.045 * size }]}>
          {figure}
        </Text>
        <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={ink} style={styles.word}>
          {over && known ? 'kcal over' : 'kcal left'}
        </T>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Edit daily targets"
        accessibilityState={{ disabled: !onTargets }}
        disabled={!onTargets}
        onPress={onTargets}
        style={({ pressed }) => [styles.targets, { opacity: pressed ? 0.6 : 1 }]}
      >
        <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tint.tone} style={styles.line}>
          {known ? `${formatNumber(eaten)} of ${formatNumber(goal)}` : ' '}
        </T>
        {known ? <MaterialSymbol name="edit" color={tint.tone} size={18} /> : null}
      </Pressable>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={known ? `${formatNumber(eaten)} of ${formatNumber(goal)} calories eaten` : 'Calories not loaded yet'}
        style={styles.badge}
      >
        <Badge
          shape={known && full ? 'sun' : 'clover'}
          size={badge}
          fill={known && over ? colors.miss : tint.tone}
          ink={known && over ? colors.canvas : tint.onTone}
          empty={{ fill: tint.soft, ink: tint.onSoft }}
          level={known ? level : 0}
          label={known ? `${percent}%` : '—'}
        />
      </View>
      <View style={styles.week}>
        {week.map((day) => (
          <Day key={day.dateKey} day={day} chosen={day.dateKey === dateKey} today={today} size={Math.min(42, Math.floor((width - 2 * SPACE.sm) / 7) - 4)} onPress={onDay} />
        ))}
      </View>
    </View>
  );
});

const SAYS = { ahead: '', nothing: 'nothing logged', kept: 'goal kept', over: 'over your goal', going: 'so far' } as const;

const Day = memo(function Day({ day, chosen, today, size, onPress }: { day: WeekDay; chosen: boolean; today: string; size: number; onPress: (dateKey: string) => void }) {
  const { colors } = useTheme();
  const tint = useTint(FOOD);
  const { dateKey, state, calories, level } = day;
  const name = weekdayShort(dateKey);
  const inner = Math.round(size * INSIDE);
  const faint = { fill: faintOn(tint, colors), ink: colors.ink };
  const shape = state === 'kept' ? 'sun' : 'clover';
  const look =
    state === 'over'
      ? { fill: colors.miss, ink: colors.canvas, icon: (ink: string) => <T allowFontScaling={false} color={ink} style={styles.alert}>!</T> }
      : state === 'kept'
        ? { fill: tint.tone, ink: tint.onTone }
        : state === 'going'
          ? { fill: tint.tone, ink: tint.onTone, empty: { fill: tint.soft, ink: tint.onSoft }, level }
          : faint;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[dateKey === today ? 'Today' : `${name}, ${dateLabel(dateKey, today)}`, calories ? `${formatNumber(calories)} calories` : '', SAYS[state]].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen, disabled: state === 'ahead' }}
      disabled={state === 'ahead'}
      onPress={() => {
        haptics.select();
        onPress(dateKey);
      }}
      style={({ pressed }) => [styles.day, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.shape, { width: size, height: size }]}>
        {chosen ? (
          <Svg width={size} height={size} viewBox={SHAPE_BOX} style={styles.ring}>
            <Path d={SHAPES[shape]} fill="none" stroke={colors.ink} strokeWidth={RING} scale={INSIDE} />
          </Svg>
        ) : null}
        {/* Made anew with its state, so a level never runs from one day's shape to another's. */}
        <Badge key={state} shape={shape} size={inner} {...look} />
      </View>
      <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={chosen ? colors.ink : quietOn(tint.stage, colors)} style={[styles.weekday, { fontWeight: chosen ? '700' : '500' }]}>
        {name}
      </T>
    </Pressable>
  );
});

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
  date: { position: 'absolute', left: 20, top: 6, height: 48, flexDirection: 'row', alignItems: 'center', gap: 2 },
  line: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  figure: { position: 'absolute', left: 20, top: 46 },
  number: { height: 62, lineHeight: 64, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false, textAlignVertical: 'center' },
  word: { fontSize: 18, lineHeight: 24, fontWeight: '500' },
  targets: { position: 'absolute', left: 20, top: 124, height: 48, flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { position: 'absolute', right: SPACE.lg, top: SPACE.lg },
  week: { position: 'absolute', left: SPACE.sm, right: SPACE.sm, bottom: 10, flexDirection: 'row' },
  day: { flex: 1, height: 78, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  shape: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: 0, top: 0 },
  alert: { fontSize: 19, lineHeight: 23, fontWeight: '700' },
  weekday: { fontSize: 13, lineHeight: 16 },
});
