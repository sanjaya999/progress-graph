/** Every collection side by side: net momentum around zero and completion share. */
import type { CollectionSummary } from '@progress-graph/core';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Divider, ProgressBar, Row, T } from '../../components/ui';
import { signedDelta, trendOf } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS } from '../../lib/tokens';
import { CollectionDot } from '../collections/shared';

export function CollectionBars({
  collections,
  selected,
}: {
  collections: CollectionSummary[];
  selected?: string;
}) {
  const { colors } = useTheme();
  const scale = Math.max(1, ...collections.map((c) => Math.abs(c.netDelta)));

  return (
    <View>
      {collections.map((collection, index) => {
        const trend = trendOf(collection.netDelta);
        const ink = { climbing: colors.done, steady: colors.ink2, declining: colors.miss }[trend];
        const share = `${(Math.abs(collection.netDelta) / scale) * 100}%` as const;
        const completion = Math.round(collection.avgCompletionRate);
        return (
          <View key={collection.id}>
            {index > 0 ? <Divider inset={GUTTER} /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${collection.name}, net ${signedDelta(collection.netDelta)}, ${completion}% completion`}
              onPress={() => router.push(`/collection/${encodeURIComponent(collection.id)}`)}
              android_ripple={{ color: colors.hairline }}
              style={{
                paddingHorizontal: GUTTER,
                paddingVertical: 14,
                gap: 8,
                opacity: selected && selected !== collection.id ? 0.4 : 1,
              }}
            >
              <Row style={{ gap: 10 }}>
                <CollectionDot color={collection.color} />
                <T variant="strong" numberOfLines={1} style={{ flex: 1 }}>
                  {collection.name}
                </T>
                <T variant="strong" color={ink}>
                  {signedDelta(collection.netDelta)}
                </T>
                <T variant="label" style={{ minWidth: 40, textAlign: 'right' }}>
                  {`${completion}%`}
                </T>
              </Row>
              <Row style={{ height: 6 }}>
                <View style={{ flex: 1, height: 6, alignItems: 'flex-end' }}>
                  {trend === 'declining' ? (
                    <View style={{ width: share, height: 6, borderRadius: RADIUS.pill, backgroundColor: colors.miss }} />
                  ) : null}
                </View>
                <View style={{ width: 1, height: 12, backgroundColor: colors.strong }} />
                <View style={{ flex: 1, height: 6 }}>
                  {trend === 'climbing' ? (
                    <View style={{ width: share, height: 6, borderRadius: RADIUS.pill, backgroundColor: colors.done }} />
                  ) : null}
                </View>
              </Row>
              <ProgressBar percent={completion} height={6} />
            </Pressable>
          </View>
        );
      })}
      <T variant="caption" style={{ paddingHorizontal: GUTTER, paddingVertical: 8 }}>
        Upper bar: net momentum, left is lost. Lower bar: completion.
      </T>
    </View>
  );
}
