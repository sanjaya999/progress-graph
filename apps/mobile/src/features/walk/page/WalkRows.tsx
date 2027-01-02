/** The walks, newest first: a few, and the rest when asked for. */
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useCardWidth } from '../../../components/graph/GraphCard';
import { TonalGroup } from '../../../components/TonalGroup';
import { T } from '../../../components/ui';
import { useTheme } from '../../../lib/theme';
import { SPACE } from '../../../lib/tokens';
import { formatTime12h } from '../../../lib/walk/math';
import { isRide } from '../../../lib/walk/ride';
import type { WalkRecord } from '../../../lib/walk/types';
import { dayWord, isNarrowCard, minutesWord, shortDay } from '../../../lib/walk/view';
import { RoutePreview } from '../RoutePreview';

const FEW = 4;
/** As many more at once as a slow phone draws without a pause. */
const MORE = 30;

export const WalkRows = memo(function WalkRows({ walks, today, onOpen }: { walks: readonly WalkRecord[]; today: string; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const [count, setCount] = useState(FEW);
  const isAll = count >= walks.length;
  const more = walks.length <= FEW ? null : isAll ? 'Show fewer' : walks.length <= count + MORE ? `All ${walks.length} walks` : `Show ${MORE} more of ${walks.length}`;
  return (
    <TonalGroup>
      {walks.slice(0, count).map((walk) => (
        <WalkRow key={walk.id} walk={walk} today={today} onOpen={onOpen} />
      ))}
      {more ? (
        <Pressable key="more" accessibilityRole="button" android_ripple={{ color: colors.hairline }} onPress={() => setCount(isAll ? FEW : count + MORE)} style={styles.more}>
          <T maxFontSizeMultiplier={1.3} color={colors.primary} style={styles.moreName}>
            {more}
          </T>
        </Pressable>
      ) : null}
    </TonalGroup>
  );
});

const WalkRow = memo(function WalkRow({ walk, today, onOpen }: { walk: WalkRecord; today: string; onOpen: (id: string) => void }) {
  const { colors } = useTheme();
  const isNarrow = isNarrowCard(useCardWidth(), useWindowDimensions().fontScale);
  const ride = isRide(walk);
  const far = (walk.distanceM / 1000).toFixed(2);
  const time = minutesWord(walk.movingMs);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${walk.title}, ${far} km, ${time}${ride ? ', Looks like a ride' : ''}`}
      android_ripple={{ color: colors.hairline }}
      onPress={() => onOpen(walk.id)}
      style={styles.row}
    >
      <RoutePreview routeEncoded={walk.previewRoute ?? walk.routeEncoded} isOwn={walk.source === 'app'} />
      <View style={styles.words}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.title}>
          {walk.title}
        </T>
        <T numberOfLines={2} maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>
          {`${shortDay(dayWord(walk.dateKey, today), isNarrow)}, ${formatTime12h(walk.startedAt)}${walk.source === 'health_connect' && walk.sourceApp ? `, ${walk.sourceApp}` : ''}`}
        </T>
      </View>
      <View style={styles.side}>
        <T maxFontSizeMultiplier={1.2} style={styles.far}>
          {far}
          <T maxFontSizeMultiplier={1.2} style={styles.unit}>{' km'}</T>
        </T>
        <T maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.sub}>
          {ride ? 'ride?' : time}
        </T>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingLeft: 10, paddingRight: SPACE.lg },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
  side: { alignItems: 'flex-end' },
  far: { fontSize: 18, lineHeight: 23, fontWeight: '700' },
  unit: { fontSize: 14, lineHeight: 23, fontWeight: '500' },
  more: { minHeight: 60, alignItems: 'center', justifyContent: 'center' },
  moreName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
});
