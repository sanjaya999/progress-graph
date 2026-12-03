/** Consistency calendar: one column per week, Monday on top, five levels of green. */
import { parseDateKey } from '@progress-graph/core';
import type { HeatmapCell } from '@progress-graph/core';
import { memo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';

import { Row, T } from '../../components/ui';
import { longDate } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';

const LABEL_WIDTH = 18;
const GAP = 3;
const LEVEL_OPACITY = [1, 0.28, 0.5, 0.74, 1];
const DAY_LABELS: Array<[row: number, label: string]> = [
  [0, 'M'],
  [2, 'W'],
  [4, 'F'],
];

/** Monday is row 0. */
const rowOf = (dateKey: string) => (parseDateKey(dateKey).getDay() + 6) % 7;

export const Heatmap = memo(function Heatmap({ cells }: { cells: HeatmapCell[] }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const offset = cells.length ? rowOf(cells[0].dateKey) : 0;
  const columns = Math.max(1, Math.ceil((offset + cells.length) / 7));
  const size = Math.max(0, Math.min(22, (width - LABEL_WIDTH - (columns - 1) * GAP) / columns));
  const step = size + GAP;
  const height = 7 * step - GAP;
  const picked = cells.find((cell) => cell.dateKey === selected);
  const active = cells.filter((cell) => cell.level > 0).length;
  const fill = (level: number) => (level === 0 ? colors.sunken : colors.done);

  return (
    <View style={{ gap: 10 }}>
      <T variant="label">
        {picked
          ? `${longDate(picked.dateKey)} · ${
              picked.completionRate === null
                ? 'nothing scored'
                : `${Math.round(picked.completionRate)}% · ${picked.doneCount} done, ${picked.semiDoneCount} semi, ${picked.notDoneCount} missed`
            }`
          : `${active} of ${cells.length} days with progress`}
      </T>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`Consistency heatmap, ${active} of the last ${cells.length} days with progress`}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onPress={(event) => {
          const column = Math.floor((event.nativeEvent.locationX - LABEL_WIDTH) / step);
          const row = Math.floor(event.nativeEvent.locationY / step);
          const cell = column >= 0 && row >= 0 && row < 7 ? cells[column * 7 + row - offset] : undefined;
          if (!cell) return setSelected(null);
          haptics.select();
          setSelected(cell.dateKey === selected ? null : cell.dateKey);
        }}
        style={{ minHeight: 100 }}
      >
        {size > 0 ? (
          <View pointerEvents="none">
            <Svg width={width} height={height}>
              {DAY_LABELS.map(([row, label]) => (
                <SvgText key={label} x={0} y={row * step + size / 2 + 3.5} fontSize={10} fill={colors.ink2}>
                  {label}
                </SvgText>
              ))}
              {cells.map((cell, index) => {
                const slot = index + offset;
                return (
                  <Rect
                    key={cell.dateKey}
                    x={LABEL_WIDTH + Math.floor(slot / 7) * step}
                    y={(slot % 7) * step}
                    width={size}
                    height={size}
                    rx={4}
                    fill={fill(cell.level)}
                    fillOpacity={LEVEL_OPACITY[cell.level]}
                    stroke={cell.dateKey === selected ? colors.ink : undefined}
                    strokeWidth={cell.dateKey === selected ? 1.5 : 0}
                  />
                );
              })}
            </Svg>
          </View>
        ) : null}
      </Pressable>
      <Row style={{ gap: 4, justifyContent: 'flex-end' }}>
        <T variant="caption" style={{ marginRight: 4 }}>
          Less
        </T>
        {LEVEL_OPACITY.map((opacity, level) => (
          <View key={level} style={{ width: 11, height: 11, borderRadius: RADIUS.mark, backgroundColor: fill(level), opacity }} />
        ))}
        <T variant="caption" style={{ marginLeft: 4 }}>
          More
        </T>
      </Row>
    </View>
  );
});
