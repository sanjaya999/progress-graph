/**
 * "Pull A vs Pull B": each variation of a split side by side. Volume and its
 * change since the variation's first session are the fair comparison, since the
 * machines and so the weights differ between variations.
 */
import { displayWeight } from '@progress-graph/core';
import type { VariationStats, WeightUnit, WorkoutVariation } from '@progress-graph/core';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Divider, ErrorBanner, PillRow, Row, Section, T } from '../../components/ui';
import { api } from '../../lib/api';
import { linePath } from '../../lib/chartGeometry';
import { useResource } from '../../lib/hooks';
import { usePreferences } from '../../lib/preferences';
import { useTheme } from '../../lib/theme';
import { GUTTER, SPACE } from '../../lib/tokens';
import { todaySplit } from '../../lib/workoutSchedule';
import { volumeText } from './shared';
import { splitKey, variationsOf } from './variations';

const SPARK_WIDTH = 72;
const SPARK_HEIGHT = 28;
/** The latest sessions the line shows. */
const SPARK_POINTS = 12;

function Sparkline({ values }: { values: number[] }) {
  const { colors } = useTheme();
  const shown = values.slice(-SPARK_POINTS);
  const min = Math.min(...shown);
  const span = Math.max(...shown) - min || 1;
  const x = (index: number) => (shown.length === 1 ? SPARK_WIDTH / 2 : 2 + (index * (SPARK_WIDTH - 4)) / (shown.length - 1));
  const y = (value: number) => SPARK_HEIGHT - 3 - ((value - min) / span) * (SPARK_HEIGHT - 6);
  const last = shown.length - 1;
  return (
    <Svg width={SPARK_WIDTH} height={SPARK_HEIGHT}>
      {shown.length > 1 ? (
        <Path d={linePath(shown, x, y)} stroke={colors.ink} strokeWidth={1.5} fill="none" strokeLinejoin="round" />
      ) : null}
      {last >= 0 ? <Circle cx={x(last)} cy={y(shown[last] ?? 0)} r={2.5} fill={colors.ink} /> : null}
    </Svg>
  );
}

function VariationLine({ stats, unit }: { stats: VariationStats; unit: WeightUnit }) {
  const { colors } = useTheme();
  const change = stats.changePercent;
  return (
    <Row style={{ gap: SPACE.md, paddingVertical: SPACE.sm }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="strong" numberOfLines={1}>
          {stats.name ?? 'No variation'}
        </T>
        <T variant="caption" numberOfLines={1}>
          {`${stats.sessionCount} ${stats.sessionCount === 1 ? 'session' : 'sessions'} · avg ${volumeText(stats.averageVolumeKg, unit)} ${unit}`}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', minWidth: 64 }}>
        <T variant="strong" color={change === null ? colors.ink2 : change > 0 ? colors.done : change < 0 ? colors.miss : colors.ink}>
          {change === null ? '—' : `${change > 0 ? '+' : ''}${change}%`}
        </T>
        <T variant="caption">since first</T>
      </View>
      <Sparkline values={stats.series.map((point) => displayWeight(point.volumeKg, unit))} />
    </Row>
  );
}

export function VariationCompare({
  today,
  unit,
  variations,
  version,
}: {
  today: string;
  unit: WeightUnit;
  variations: readonly WorkoutVariation[];
  /** Changes after a workout or variation is edited, to reload. */
  version: number;
}) {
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
  const { reload } = resource;
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);

  const trained = resource.data?.variations.filter((stats) => stats.variationId !== null && stats.sessionCount > 0) ?? [];
  if (!split || (trained.length < 2 && !resource.error)) return null;

  return (
    <>
      <Divider />
      <Section title={trained.length === 2 ? `${trained[0]?.name} vs ${trained[1]?.name}` : `${split} variations`}>
        {splits.length > 1 ? (
          <PillRow options={splits.map((label) => ({ value: label, label }))} value={split} onChange={setChosen} />
        ) : null}
        <ErrorBanner message={resource.error} onRetry={reload} />
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.xl }}>
          {trained.map((stats) => (
            <VariationLine key={stats.variationId} stats={stats} unit={unit} />
          ))}
          <T variant="caption">Session volume, since the machines differ between variations.</T>
        </View>
      </Section>
    </>
  );
}
