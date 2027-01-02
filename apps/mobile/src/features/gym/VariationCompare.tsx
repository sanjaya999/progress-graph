/**
 * "Pull A or Pull B": the ways one split is trained, side by side. Volume and its change since the first
 * session are the fair comparison, since the machines and so the weights differ between them.
 */
import type { VariationStats, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useCardWidth } from '../../components/graph/GraphCard';
import { TextTabs } from '../../components/TextTabs';
import { ErrorBanner, T } from '../../components/ui';
import { api } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useResource } from '../../lib/hooks';
import { usePreferences } from '../../lib/preferences';
import { useTheme, useTint } from '../../lib/theme';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { todaySplit } from '../../lib/workoutSchedule';
import { volumeText } from './shared';
import { splitKey, variationsOf } from './variations';

const gainText = (change: number | null) => (change === null ? '—' : `${change > 0 ? '+' : ''}${formatNumber(change)}%`);

export const VariationCompare = memo(function VariationCompare({
  today,
  unit,
  variations,
  colorOf,
  version,
}: {
  today: string;
  unit: WeightUnit;
  variations: readonly WorkoutVariation[];
  /** The colors of the week's splits, by `splitKey`. */
  colorOf: ReadonlyMap<string, string>;
  /** Changes after a workout or variation is edited, to reload. */
  version: number;
}) {
  const { colors } = useTheme();
  const width = useCardWidth();
  const { preferences } = usePreferences();
  // Splits with two or more variations, today's first.
  const splits = useMemo(() => {
    const labels = new Map<string, string>();
    for (const variation of variations) {
      const key = splitKey(variation.split);
      if (!labels.has(key) && variationsOf(variations, variation.split).length > 1) labels.set(key, variation.split.trim());
    }
    const schedule = preferences.workoutSchedule;
    const todays = schedule ? splitKey(todaySplit(schedule, today).label) : null;
    return [...labels].sort(([a], [b]) => Number(b === todays) - Number(a === todays)).map(([, label]) => label);
  }, [variations, preferences.workoutSchedule, today]);
  const [chosen, setChosen] = useState<string | null>(null);
  const split = splits.find((label) => label === chosen) ?? splits[0];

  const resource = useResource(
    `gym-compare:${split ? splitKey(split) : ''}`,
    async () => (split ? (await api.gym.compareVariations(split)).comparison : null),
    { keepPrevious: true },
  );
  const tint = useTint(split ? colorOf.get(splitKey(split)) : null);
  const { reload } = resource;
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);

  const trained = resource.data?.variations.filter((stats) => stats.variationId !== null && stats.sessionCount > 0) ?? [];
  if (!split || (trained.length < 2 && !resource.error)) return null;

  // The one that gained most wears the strong color.
  const best = trained.reduce((top, stats, index) => ((stats.changePercent ?? -Infinity) > (trained[top]?.changePercent ?? -Infinity) ? index : top), 0);
  const across = Math.min(trained.length, 2);
  return (
    <>
      <T accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.3} style={styles.title}>
        {trained.length === 2 ? `${trained[0].name} or ${trained[1].name}` : `Ways to train ${split}`}
      </T>
      {splits.length > 1 ? (
        <TextTabs label="Split" options={splits.map((label) => ({ value: label, label }))} value={split} onChange={setChosen} color={tint.tone} />
      ) : null}
      <ErrorBanner message={resource.error} onRetry={reload} />
      <View style={styles.cards}>
        {trained.map((stats, index) => (
          <Card
            key={stats.variationId}
            stats={stats}
            unit={unit}
            fill={index === best ? tint.tone : tint.stage}
            ink={index === best ? tint.onTone : tint.tone}
            name={index === best ? tint.onTone : colors.ink}
            width={Math.floor((width - (across - 1) * JOINT) / across)}
          />
        ))}
      </View>
    </>
  );
});

function Card({ stats, unit, fill, ink, name, width }: { stats: VariationStats; unit: WeightUnit; fill: string; ink: string; name: string; width: number }) {
  return (
    <View accessible style={[styles.card, { width, backgroundColor: fill }]}>
      <T numberOfLines={1} color={name} style={styles.name}>
        {stats.name ?? 'No variation'}
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} color={ink} style={styles.gain}>
        {gainText(stats.changePercent)}
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} color={ink} style={styles.sub}>
        {`${stats.sessionCount} ${stats.sessionCount === 1 ? 'time' : 'times'}, volume`}
      </T>
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} color={ink} style={styles.sub}>
        {`${volumeText(stats.averageVolumeKg, unit)} ${unit} each`}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: GUTTER, paddingTop: SPACE.xxl + SPACE.sm, paddingBottom: SPACE.md, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: JOINT, paddingHorizontal: SPACE.lg },
  card: { padding: SPACE.lg, borderRadius: RADIUS.group },
  name: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  gain: { fontSize: 34, lineHeight: 42, fontWeight: '700', letterSpacing: -0.7 },
  sub: { fontSize: 14, lineHeight: 19 },
});
