/** Estimated 1RM and top weight for one machine over time, with all-time records. */
import type { WeightUnit } from '@progress-graph/core';
import { displayWeight } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { LineChart } from '../../components/charts';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { EmptyState, ErrorBanner, Loading, PillRow, Row, T } from '../../components/ui';
import { api } from '../../lib/api';
import type { GymAnalytics, GymRange } from '../../lib/api';
import { shortDate } from '../../lib/format';
import { useResource } from '../../lib/hooks';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { compactTick, volumeText, weightText } from './shared';

function Record({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ width: '50%', gap: 2, paddingVertical: 8 }}>
      <T variant="heading" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T variant="caption">{label}</T>
    </View>
  );
}

export function Progression({
  today,
  range,
  unit,
  exercises,
  version,
}: {
  today: string;
  range: GymRange;
  unit: WeightUnit;
  exercises: GymAnalytics['loggedExercises'];
  /** Changes after a workout is edited, to reload the chart. */
  version: number;
}) {
  const { colors } = useTheme();
  const [chosen, setChosen] = useState<string>();
  const [index, setIndex] = useState<number | null>(null);
  const exercise = exercises.find((e) => e.exerciseId === chosen) ?? exercises[0];
  const exerciseId = exercise?.exerciseId;

  // Switching exercise or range keeps the last chart and records up until the new ones load.
  const resource = useResource(
    `gym-progress:${today}:${range}:${exerciseId}`,
    async () => (exerciseId ? (await api.gym.analytics({ dateKey: today, range, exerciseId })).exerciseProgress : null),
    { keepPrevious: true },
  );
  const { reload } = resource;
  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);
  useEffect(() => setIndex(null), [exerciseId, range]);

  if (!exercise) return <EmptyState text="Log a workout to see strength build per machine." />;

  const progress = resource.data;
  const points = progress?.points ?? [];
  const records = progress?.personalRecords;
  const point = index === null ? points.at(-1) : (points[index] ?? points.at(-1));

  return (
    <View style={{ gap: 8 }}>
      <PillRow
        options={exercises.map((e) => ({
          value: e.exerciseId,
          label: e.exerciseName,
          leading: (ink: string) => <EquipmentIcon equipment={e.equipment} size={18} color={ink} />,
        }))}
        value={exercise.exerciseId}
        onChange={setChosen}
      />
      <ErrorBanner message={resource.error} onRetry={resource.reload} />
      <View style={{ paddingHorizontal: GUTTER, gap: 8, minHeight: 236 }}>
        {!progress ? (
          resource.error ? null : (
            <Loading />
          )
        ) : !point ? (
          <EmptyState text="No sets for this machine in this range." />
        ) : (
          <>
            <T variant="label">
              {`${shortDate(point.dateKey)} · 1RM ${weightText(point.estimated1RMKg, unit)} · top ${weightText(point.topWeightKg, unit)}`}
            </T>
            <LineChart
              values={points.map((p) => displayWeight(p.estimated1RMKg, unit))}
              compare={points.map((p) => displayWeight(p.topWeightKg, unit))}
              labels={points.map((p) => shortDate(p.dateKey))}
              formatTick={compactTick}
              selected={index}
              onSelect={setIndex}
              accessibilityLabel={`${exercise.exerciseName} estimated one rep max and top weight, latest ${weightText(point.estimated1RMKg, unit)}`}
            />
            <Row style={{ gap: 16 }}>
              <Row style={{ gap: 6 }}>
                <View style={{ width: 16, height: 2, backgroundColor: colors.ink }} />
                <T variant="caption">Estimated 1RM</T>
              </Row>
              <Row style={{ gap: 3 }}>
                <View style={{ width: 6, height: 2, backgroundColor: colors.ink2 }} />
                <View style={{ width: 6, height: 2, backgroundColor: colors.ink2 }} />
                <T variant="caption" style={{ marginLeft: 3 }}>
                  Top weight
                </T>
              </Row>
            </Row>
          </>
        )}
      </View>
      {records ? (
        <View style={{ paddingHorizontal: GUTTER }}>
          <T variant="strong">All-time records</T>
          <Row style={{ flexWrap: 'wrap' }}>
            <Record label="Heaviest weight" value={weightText(records.maxWeightKg, unit)} />
            <Record label="Best estimated 1RM" value={weightText(records.maxEstimated1RMKg, unit)} />
            <Record label="Best session volume" value={`${volumeText(records.maxSessionVolumeKg, unit)} ${unit}`} />
            <Record label="Working sets" value={String(records.totalSets)} />
          </Row>
        </View>
      ) : null}
    </View>
  );
}
