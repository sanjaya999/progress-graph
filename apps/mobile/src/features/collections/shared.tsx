import { computeCollectionSummaries } from '@progress-graph/core';
import type { Collection } from '@progress-graph/core';
import { View } from 'react-native';

import { ProgressBar, Row, T } from '../../components/ui';
import { shortDate } from '../../lib/format';
import type { Palette } from '../../lib/palette';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';

/** Offered for a collection. Red is left out: it means missed. Collections made with it keep it. */
export const COLLECTION_COLORS = ['#111111', '#5E6C84', '#2F6F8F', '#3F7D5C', '#9A6B2F', '#6B5B95'];

/** Near-black follows the theme's ink so it never vanishes on a black canvas. */
export function collectionColor(color: string, palette: Palette): string {
  if (!color.startsWith('#') || ['#000000', '#111111', '#222222'].includes(color.toLowerCase())) {
    return palette.ink;
  }
  return color;
}

export function CollectionDot({ color, size = 10 }: { color: string; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: RADIUS.pill, backgroundColor: collectionColor(color, colors) }} />
  );
}

export interface Sprint {
  daysTotal: number | null;
  daysElapsed: number | null;
  daysRemaining: number | null;
}

/** Sprint day counts for a collection fetched without its summary; the math lives in core. */
export function sprintOf(collection: Collection, today: string): Sprint {
  const [summary] = computeCollectionSummaries({
    collections: [collection],
    goals: [],
    checkIns: [],
    endDateKey: today,
    range: 'all',
    includeArchived: true,
  });
  return summary;
}

export function sprintLabel(sprint: Sprint, startDate?: string | null, targetDate?: string | null): string | null {
  const { daysTotal, daysElapsed } = sprint;
  if (daysTotal !== null && daysElapsed !== null) {
    if (daysElapsed === 0 && startDate) return `Starts ${shortDate(startDate)} · ${daysTotal} days`;
    return `Day ${daysElapsed} of ${daysTotal}`;
  }
  if (targetDate) return `Target ${shortDate(targetDate)}`;
  return startDate ? `Since ${shortDate(startDate)}` : null;
}

export function SprintProgress({ collection, today }: { collection: Collection; today: string }) {
  const sprint = sprintOf(collection, today);
  const { daysTotal, daysElapsed, daysRemaining } = sprint;
  if (daysTotal === null || daysElapsed === null) return null;
  const finished = Boolean(collection.targetDate && today > collection.targetDate);
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="strong">{sprintLabel(sprint, collection.startDate, collection.targetDate)}</T>
        <T variant="label">
          {finished ? 'Sprint finished' : `${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left`}
        </T>
      </Row>
      <ProgressBar percent={(daysElapsed * 100) / daysTotal} />
      <T variant="caption">{`${shortDate(collection.startDate!)} to ${shortDate(collection.targetDate!)}`}</T>
    </View>
  );
}
