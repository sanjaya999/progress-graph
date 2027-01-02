/** Today's machines: what was lifted last time and how many sets are done. A tap opens training there. */
import type { WeightUnit } from '@progress-graph/core';
import { ChevronRight } from 'lucide-react-native';
import { memo } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { EquipmentIcon } from '../../components/EquipmentIcon';
import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { openLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { SPACE } from '../../lib/tokens';
import type { DraftBlock } from './draft';
import { weightText } from './shared';
import { bestSet } from './today';
import type { TodayWorkout } from './useTodayWorkout';

export function Tick({ color, size = 26 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5.5 12.5l4.2 4.2 9-9.4" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export const doneIn = (block: DraftBlock) => block.sets.filter((set) => set.done).length;

export const MachineRows = memo(function MachineRows({
  blocks,
  lastTime,
  unit,
  tint,
  onOpen,
}: {
  blocks: readonly DraftBlock[];
  lastTime: TodayWorkout['lastTime'];
  unit: WeightUnit;
  tint: Tint;
  onOpen: (block: DraftBlock) => void;
}) {
  const { colors } = useTheme();
  const open = openLook(tint, colors);
  return (
    <TonalGroup>
      {blocks.map((block) => {
        const done = doneIn(block);
        const full = done > 0 && done === block.sets.length;
        const best = bestSet(lastTime[block.exerciseId]);
        const detail = best ? `Last ${best.weightKg > 0 ? `${weightText(best.weightKg, unit)} × ` : ''}${best.reps}${best.weightKg > 0 ? '' : ' reps'}` : 'First time';
        return (
          <PageRow
            key={block.key}
            label={`${block.name}, ${done} of ${block.sets.length} sets done, ${detail}`}
            title={block.name}
            sub={detail}
            onPress={() => onOpen(block)}
            badge={
              <Badge
                shape={full ? 'sun' : 'clover'}
                size={52}
                {...(full ? { fill: tint.tone, ink: tint.onTone } : open)}
                icon={(ink) => (full ? <Tick color={ink} /> : <EquipmentIcon equipment={block.equipment} size={27} color={ink} />)}
              />
            }
            count={`${done}/${block.sets.length}`}
            countColor={full ? open.ink : done ? colors.ink : colors.ink2}
          />
        );
      })}
    </TonalGroup>
  );
});

/** A row of the page that leads somewhere. */
export function PageRow({
  badge,
  title,
  sub,
  label,
  count,
  countColor,
  onPress,
}: {
  badge: ReactNode;
  title: string;
  sub: string;
  /** Read out in place of the title and the line under it. */
  label?: string;
  count?: string;
  countColor?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? `${title}, ${sub}`}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={styles.row}
    >
      {badge}
      <View style={styles.words}>
        <T numberOfLines={2} style={styles.title}>
          {title}
        </T>
        <T numberOfLines={1} color={colors.ink2} style={styles.sub}>
          {sub}
        </T>
      </View>
      {count ? (
        <T maxFontSizeMultiplier={1.3} color={countColor} style={styles.count}>
          {count}
        </T>
      ) : null}
      <ChevronRight size={22} color={colors.ink2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: SPACE.md, paddingRight: SPACE.md, paddingVertical: 11 },
  words: { flex: 1, gap: 1 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
  count: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
});
