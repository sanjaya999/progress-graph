/** How it went in the range: done, semi and missed by weight, then the same for daily, weekly and monthly goals. */
import type { AnalyticsRange, Cadence, CadenceBreakdown } from '@progress-graph/core';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { RangeRow } from '../../components/graph/GraphCard';
import { T } from '../../components/ui';
import { countsText, outcomesOf, percentText } from '../../lib/analyticsView';
import type { Analytics } from '../../lib/api';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { RANGES } from './Graphs';

const CADENCES: ReadonlyArray<{ value: Cadence; name: string }> = [
  { value: 'daily', name: 'Daily' },
  { value: 'weekly', name: 'Weekly' },
  { value: 'monthly', name: 'Monthly' },
];

export const Went = memo(function Went({
  data,
  range,
  onRange,
  tint,
}: {
  /** Undefined while nothing is loaded. */
  data: Analytics | undefined;
  range: AnalyticsRange;
  onRange: (range: AnalyticsRange) => void;
  tint: Tint;
}) {
  const { colors, surfaces } = useTheme();
  const quiet = quietLook(colors);
  const outcomes = outcomesOf(data?.outcomeDistribution);
  return (
    <View style={styles.part}>
      <View style={styles.head}>
        <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
          How it went
        </T>
        <RangeRow options={RANGES} value={range} onChange={onRange} color={tint.tone} />
      </View>
      {data ? (
        <>
          {outcomes ? (
            <View accessible accessibilityRole="image" accessibilityLabel={`${outcomes.done}% done, ${outcomes.semi}% semi, ${outcomes.missed}% missed`} style={styles.tiles}>
              <View style={[styles.tile, styles.done, { flexGrow: outcomes.done, backgroundColor: tint.tone }]}>
                <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={tint.onTone} style={styles.large}>{`${outcomes.done}%`}</T>
                <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={tint.onTone} style={styles.word}>done</T>
              </View>
              <Small share={outcomes.semi} word="semi" least={62} fill={quiet.fill} ink={quiet.ink} />
              <Small share={outcomes.missed} word="missed" least={74} fill={colors.missStage} ink={colors.miss} last />
            </View>
          ) : (
            <View style={[styles.none, { backgroundColor: surfaces.card }]}>
              <T color={colors.ink2} style={styles.word}>
                Nothing scored in these days
              </T>
            </View>
          )}
          <View style={[styles.rows, { backgroundColor: surfaces.card }]}>
            {CADENCES.map(({ value, name }) => (
              <CadenceRow key={value} name={name} data={data.summary.cadenceBreakdown[value]} tint={tint} />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
});

function Small({ share, word, least, fill, ink, last = false }: { share: number; word: string; least: number; fill: string; ink: string; last?: boolean }) {
  return (
    <View style={[styles.tile, styles.small, { flexGrow: share, minWidth: least, backgroundColor: fill }, last && styles.last]}>
      <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={ink} style={styles.medium}>{`${share}%`}</T>
      <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={ink} style={styles.word}>{word}</T>
    </View>
  );
}

/** One bar with its score; a tap shows the numbers behind it. */
function CadenceRow({ name, data, tint }: { name: string; data: CadenceBreakdown; tint: Tint }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const score = percentText(data.completionRate);
  const counts = countsText(data);
  const parts = [
    { count: data.doneCount, color: tint.tone },
    { count: data.semiDoneCount, color: colors.ink3 },
    { count: data.notDoneCount, color: colors.miss },
    // What is still open stays empty.
    { count: data.pendingCount, color: 'transparent' },
  ].filter((part) => part.count > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${data.completionRate === null ? 'nothing scored' : score}, ${counts}`}
      accessibilityState={{ expanded: open }}
      onPress={() => {
        haptics.select();
        setOpen(!open);
      }}
      style={({ pressed }) => [styles.cadence, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={styles.line}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.name}>
          {name}
        </T>
        <View style={[styles.bar, { backgroundColor: quietLook(colors).fill }]}>
          {data.completionRate === null ? null : parts.map((part, index) => <View key={index} style={{ flex: part.count, backgroundColor: part.color }} />)}
        </View>
        <T numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.score}>
          {score}
        </T>
      </View>
      {open ? (
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.counts}>
          {counts}
        </T>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  part: { paddingTop: SPACE.xl },
  // On a narrow phone or with large text the ranges go under the words.
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingLeft: GUTTER, paddingRight: SPACE.sm, paddingBottom: SPACE.xs },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2, paddingVertical: SPACE.xs },
  tiles: { flexDirection: 'row', gap: JOINT, height: 92, marginHorizontal: SPACE.lg },
  tile: { flexBasis: 0, flexShrink: 1, paddingVertical: SPACE.md, borderRadius: RADIUS.sm },
  done: { minWidth: 96, paddingHorizontal: 18, borderTopLeftRadius: RADIUS.ribbon },
  small: { alignItems: 'center' },
  last: { borderTopRightRadius: RADIUS.ribbon },
  large: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.68 },
  medium: { fontSize: 22, lineHeight: 40, fontWeight: '700' },
  word: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  none: { minHeight: 64, justifyContent: 'center', marginHorizontal: SPACE.lg, paddingHorizontal: SPACE.xl, borderRadius: RADIUS.sm, borderTopLeftRadius: RADIUS.ribbon, borderTopRightRadius: RADIUS.ribbon },
  rows: {
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingHorizontal: SPACE.xl,
    paddingTop: 6,
    paddingBottom: 10,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  cadence: { minHeight: 52, justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { width: 70, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  bar: { flex: 1, flexDirection: 'row', gap: 2, height: 14, borderRadius: RADIUS.pill, overflow: 'hidden' },
  score: { width: 52, textAlign: 'right', fontSize: 18, lineHeight: 24, fontWeight: '700' },
  counts: { fontSize: 14, lineHeight: 19, paddingBottom: SPACE.sm, paddingTop: 6 },
});
