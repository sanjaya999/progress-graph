/** One chosen day or week in place of the facts: score, points, what was answered, written, eaten and weighed. */
import type { RecordedCheckInStatus } from '@progress-graph/core';
import { Circle, X } from 'lucide-react-native';
import { memo, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '../../components/Badge';
import { useCardWidth } from '../../components/graph/GraphCard';
import { ErrorBanner, T } from '../../components/ui';
import { isPerfect, percentText, periodName, pointsText } from '../../lib/analyticsView';
import type { Figures, Period, Written } from '../../lib/analyticsView';
import { formatNumber, longDate, shortDate, weekdayShort } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { glide } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import { paleLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { AnswerIcon } from '../goals/AnswerIcon';

const BADGE = 64;
const RISE = 14;

export const PeriodCard = memo(function PeriodCard({
  period,
  today,
  figures,
  notes,
  body,
  tint,
  error,
  onRetry,
  onClear,
  onSwap,
  onDay,
}: {
  period: Period;
  today: string;
  /** Undefined while they are not known. */
  figures: Figures | undefined;
  notes: readonly Written[] | undefined;
  /** Food and weight; empty for none. */
  body: string;
  tint: Tint;
  error: string | null;
  onRetry: () => void;
  onClear: () => void;
  /** Between the day and its whole week. */
  onSwap: () => void;
  /** A day of the week. */
  onDay: (dateKey: string) => void;
}) {
  const { colors, surfaces } = useTheme();
  const week = period.mode === 'week';
  const score = figures?.score ?? null;
  const pale = paleLook(tint, colors);
  const full = isPerfect(score);
  const look = full ? { fill: tint.tone, ink: tint.onTone } : pale;
  const counts: Array<{ status: RecordedCheckInStatus | 'open'; text: string; ink: string }> = figures
    ? [
        { status: 'done', text: `${formatNumber(figures.done)} done`, ink: colors.ink },
        { status: 'semi_done', text: `${formatNumber(figures.semi)} semi`, ink: colors.ink2 },
        { status: 'not_done', text: `${formatNumber(figures.missed)} missed`, ink: colors.miss },
        ...(figures.open ? [{ status: 'open' as const, text: `${formatNumber(figures.open)} open`, ink: colors.ink2 }] : []),
      ]
    : [];
  return (
    <Rise key={period.mode}>
      <View style={[styles.card, { backgroundColor: surfaces.card }]}>
        <View style={styles.top}>
          <Badge shape={full ? 'sun' : 'clover'} size={BADGE} type={18} label={percentText(score)} {...look} />
          <View style={styles.words} accessibilityLiveRegion="polite">
            <T accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.name}>
              {periodName(period, today)}
            </T>
            <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.points}>
              {!figures ? ' ' : score === null ? 'Nothing scored' : pointsText(figures.points)}
            </T>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={week ? 'Close this week' : 'Close this day'}
            onPress={onClear}
            style={({ pressed }) => [styles.close, { opacity: pressed ? 0.6 : 1 }]}
          >
            <X size={20} color={colors.ink} strokeWidth={2.2} />
          </Pressable>
        </View>
        <View style={styles.counts}>
          {counts.map(({ status, text, ink }) => (
            <View key={status} style={styles.count}>
              {status === 'open' ? <Circle size={16} color={ink} strokeWidth={2.2} /> : <AnswerIcon status={status} color={ink} size={18} />}
              <T maxFontSizeMultiplier={1.2} color={ink} style={styles.countText}>
                {text}
              </T>
            </View>
          ))}
        </View>
        {week && figures ? <Days figures={figures} tint={tint} onDay={onDay} /> : null}
        {error ? <ErrorBanner message={error} onRetry={onRetry} /> : null}
        {notes?.map((note) => (
          <View key={note.dateKey} style={styles.note}>
            {week ? (
              <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.small}>
                {longDate(note.dateKey)}
              </T>
            ) : null}
            {note.text ? <T style={styles.text}>{note.text}</T> : null}
            {note.thanks ? (
              <T color={note.text ? colors.ink2 : colors.ink} style={styles.text}>
                {`Grateful for: ${note.thanks}`}
              </T>
            ) : null}
          </View>
        ))}
        <View style={styles.foot}>
          <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={[styles.small, styles.words]}>
            {body}
          </T>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              haptics.select();
              onSwap();
            }}
            style={({ pressed }) => [styles.swap, { opacity: pressed ? 0.6 : 1 }]}
          >
            <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.swapName}>
              {week ? 'Just the day' : 'Whole week'}
            </T>
          </Pressable>
        </View>
      </View>
    </Rise>
  );
});

/** The week day by day, each a way to that day. */
function Days({ figures, tint, onDay }: { figures: Figures; tint: Tint; onDay: (dateKey: string) => void }) {
  const { colors } = useTheme();
  const pale = paleLook(tint, colors);
  const size = Math.min(40, Math.floor((useCardWidth() - 2 * SPACE.lg) / 7) - 4);
  return (
    <View style={styles.days}>
      {figures.days.map(({ dateKey, score }) => {
        const full = isPerfect(score);
        return (
          <Pressable
            key={dateKey}
            accessibilityRole="button"
            accessibilityLabel={`${weekdayShort(dateKey)}, ${shortDate(dateKey)}, ${score === null ? 'nothing scored' : percentText(score)}`}
            onPress={() => {
              haptics.select();
              onDay(dateKey);
            }}
            style={({ pressed }) => [styles.day, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Badge shape={full ? 'sun' : 'clover'} size={size} type={full ? 11 : 13} label={score === null ? '—' : percentText(score).replace('%', '')} {...(full ? { fill: tint.tone, ink: tint.onTone } : pale)} />
            <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={colors.ink2} style={styles.weekday}>
              {weekdayShort(dateKey)}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Comes up from a little below when it opens. */
function Rise({ children }: { children: ReactNode }) {
  const [up] = useState(() => new Animated.Value(0));
  useEffect(() => glide(up, 1), [up]);
  return <Animated.View style={{ opacity: up, transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] }) }] }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingTop: SPACE.md,
    paddingLeft: SPACE.lg,
    paddingRight: 6,
    paddingBottom: SPACE.lg,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  words: { flex: 1 },
  name: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  points: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, paddingTop: 14, paddingLeft: SPACE.xs, minHeight: 36 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  countText: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  days: { flexDirection: 'row', paddingTop: SPACE.sm, paddingRight: 10 },
  day: { flex: 1, maxWidth: '14.2857%', minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: SPACE.xs },
  weekday: { fontSize: 12, lineHeight: 16 },
  note: { paddingTop: SPACE.md, paddingLeft: SPACE.xs, paddingRight: 14 },
  text: { fontSize: 17, lineHeight: 24 },
  small: { fontSize: 14, lineHeight: 19 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingTop: SPACE.xs, paddingLeft: SPACE.xs, paddingRight: 6 },
  swap: { height: 48, paddingHorizontal: SPACE.sm, justifyContent: 'center' },
  swapName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
