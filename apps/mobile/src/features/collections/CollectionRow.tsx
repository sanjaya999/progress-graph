import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, View } from 'react-native';

import { T } from '../../components/ui';
import type { ServerCollection } from '../../lib/api';
import { signedDelta, trendOf } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { CollectionDot, sprintLabel } from './shared';

/** Name, sprint day, streak and net change; opens the collection's own screen. */
export const CollectionRow = memo(function CollectionRow({ collection }: { collection: ServerCollection }) {
  const { colors } = useTheme();
  const trend = trendOf(collection.netDelta);
  const ink = { climbing: colors.done, steady: colors.ink2, declining: colors.miss }[trend];
  const detail = [
    sprintLabel(collection, collection.startDate, collection.targetDate),
    `${collection.goalCount} ${collection.goalCount === 1 ? 'goal' : 'goals'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${collection.name}, ${detail}, ${collection.streakDays} day streak, net ${signedDelta(collection.netDelta)}`}
      onPress={() => router.push(`/collection/${encodeURIComponent(collection.id)}`)}
      android_ripple={{ color: colors.hairline }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GUTTER, paddingVertical: 14 }}
    >
      <CollectionDot color={collection.color} />
      <View style={{ flex: 1 }}>
        <T variant="strong" numberOfLines={1}>
          {collection.name}
        </T>
        <T variant="caption" numberOfLines={1}>
          {detail}
        </T>
      </View>
      <T variant="label">{`🔥 ${collection.streakDays}d`}</T>
      <T variant="strong" color={ink} style={{ minWidth: 48, textAlign: 'right' }}>
        {signedDelta(collection.netDelta)}
      </T>
      <ChevronRight size={18} color={colors.ink3} />
    </Pressable>
  );
});
