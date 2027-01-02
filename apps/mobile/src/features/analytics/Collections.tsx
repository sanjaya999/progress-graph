/** Every collection with its score and points in the range. A tap opens the page for it alone. */
import type { CollectionSummary } from '@progress-graph/core';
import { ChevronRight } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '../../components/Badge';
import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import { isPerfect, percentText, pointsText, signedCount } from '../../lib/analyticsView';
import { goalCount } from '../../lib/plansView';
import { useTheme, useTint } from '../../lib/theme';
import { paleLook } from '../../lib/tint';
import { SPACE } from '../../lib/tokens';

const BADGE = 56;

export const Collections = memo(function Collections({
  collections,
  streaks,
  onOpen,
}: {
  /** Scored over the range. */
  collections: readonly CollectionSummary[];
  /** Days in a row of each, over all time. */
  streaks: ReadonlyMap<string, number>;
  onOpen: (id: string) => void;
}) {
  return (
    <TonalGroup>
      {collections.map((collection) => (
        <CollectionRow key={collection.id} collection={collection} streak={streaks.get(collection.id) ?? collection.streakDays} onOpen={onOpen} />
      ))}
    </TonalGroup>
  );
});

const CollectionRow = memo(function CollectionRow({ collection, streak, onOpen }: { collection: CollectionSummary; streak: number; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const tint = useTint(collection.color);
  const { id, name, avgCompletionRate, netDelta } = collection;
  // The summary says 0 for nothing scored; something scored at 0% has lost points.
  const score = avgCompletionRate === 0 && netDelta === 0 ? null : avgCompletionRate;
  const sub = [goalCount(collection.goalCount), streak > 0 ? `${streak} day streak` : null].filter(Boolean).join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${score === null ? 'nothing scored' : `${percentText(score)}, ${pointsText(netDelta)}`}, ${sub}`}
      accessibilityHint="Shows this page for it alone"
      onPress={() => onOpen(id)}
      android_ripple={{ color: colors.hairline }}
      style={styles.row}
    >
      <Badge shape={isPerfect(score) ? 'sun' : 'clover'} size={BADGE} type={16} fill={tint.tone} ink={tint.onTone} empty={paleLook(tint, colors)} level={(score ?? 0) / 100} label={percentText(score)} />
      <View style={styles.words}>
        <T numberOfLines={2} maxFontSizeMultiplier={1.15} style={styles.name}>
          {name}
        </T>
        <T numberOfLines={2} maxFontSizeMultiplier={1.15} color={colors.ink2} style={styles.sub}>
          {sub}
        </T>
      </View>
      <T numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.gain}>
        {signedCount(netDelta)}
      </T>
      <ChevronRight size={20} color={colors.ink2} strokeWidth={2.4} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, paddingLeft: SPACE.md, paddingRight: SPACE.lg },
  words: { flex: 1 },
  name: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
  gain: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
});
