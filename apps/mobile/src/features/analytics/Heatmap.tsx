/** Consistency calendar: one column per week, Monday on top, five levels of green. A tap or a finger that slides over it chooses a day. */
import { parseDateKey } from '@progress-graph/core';
import type { HeatmapCell } from '@progress-graph/core';
import { memo, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';

import { Row, T } from '../../components/ui';
import type { Bounds } from '../../lib/analyticsView';
import { longDate } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { RADIUS } from '../../lib/tokens';

const LABEL_WIDTH = 18;
const GAP = 3;
/** How strong the green of each level is; level 0 is a day without progress. */
export const LEVEL_OPACITY = [1, 0.28, 0.5, 0.74, 1];
const DAY_LABELS: Array<[row: number, label: string]> = [
  [0, 'M'],
  [2, 'W'],
  [4, 'F'],
];
/** Sideways travel before a finger chooses days instead of scrolling the page. */
const SLIDE_SLOP = 6;

/** Monday is row 0. */
const rowOf = (dateKey: string) => (parseDateKey(dateKey).getDay() + 6) % 7;

export const Heatmap = memo(function Heatmap({
  cells,
  chosen,
  onChoose,
}: {
  cells: HeatmapCell[];
  /** The day or week to outline. */
  chosen: Pick<Bounds, 'start' | 'end'> | null;
  /** Null when the chosen day, or a place without one, is tapped. */
  onChoose: (dateKey: string | null) => void;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);

  const offset = cells.length ? rowOf(cells[0].dateKey) : 0;
  const columns = Math.max(1, Math.ceil((offset + cells.length) / 7));
  const size = Math.max(0, Math.min(22, (width - LABEL_WIDTH - (columns - 1) * GAP) / columns));
  const step = size + GAP;
  const height = 7 * step - GAP;
  const day = chosen && chosen.start === chosen.end ? chosen.start : null;
  const picked = cells.find((cell) => cell.dateKey === day);
  const active = cells.filter((cell) => cell.level > 0).length;
  const empty = quietLook(colors).fill;
  const fill = (level: number) => (level === 0 ? empty : colors.done);
  const cellAt = (x: number, y: number) => {
    const column = Math.floor((x - LABEL_WIDTH) / step);
    const row = Math.floor(y / step);
    return column >= 0 && row >= 0 && row < 7 ? cells[column * 7 + row - offset] : undefined;
  };

  const latest = useRef({ cellAt, day, height, onChoose });
  latest.current = { cellAt, day, height, onChoose };
  const slide = useMemo(() => {
    const from = { x: 0, y: 0 };
    const choose = (x: number, y: number) => {
      const now = latest.current;
      // A finger that leaves the map above or below stays on its first or last row.
      const cell = now.cellAt(x, Math.max(0, Math.min(now.height - 1, y)));
      if (!cell || cell.dateKey === now.day) return;
      haptics.select();
      now.onChoose(cell.dateKey);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > SLIDE_SLOP && Math.abs(dx) > Math.abs(dy) * 1.2,
      onPanResponderGrant: ({ nativeEvent }) => {
        from.x = nativeEvent.locationX;
        from.y = nativeEvent.locationY;
        choose(from.x, from.y);
      },
      onPanResponderMove: (_, { dx, dy }) => choose(from.x + dx, from.y + dy),
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  return (
    <View style={{ gap: 10 }}>
      {/* One line always, so that the map never moves under the finger. */}
      <T variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {picked
          ? `${longDate(picked.dateKey)} · ${
              picked.completionRate === null
                ? 'nothing scored'
                : `${Math.round(picked.completionRate)}% · ${picked.doneCount} done, ${picked.semiDoneCount} semi, ${picked.notDoneCount} missed`
            }`
          : `${active} of ${cells.length} days with progress`}
      </T>
      <View {...slide.panHandlers}>
        <Pressable
          accessibilityRole="image"
          accessibilityLabel={`Consistency heatmap, ${active} of the last ${cells.length} days with progress`}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onPress={(event) => {
            const cell = cellAt(event.nativeEvent.locationX, event.nativeEvent.locationY);
            if (!cell) return onChoose(null);
            haptics.select();
            onChoose(cell.dateKey === day ? null : cell.dateKey);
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
                  const outlined = chosen !== null && cell.dateKey >= chosen.start && cell.dateKey <= chosen.end;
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
                      stroke={outlined ? colors.ink : undefined}
                      strokeWidth={outlined ? 1.5 : 0}
                    />
                  );
                })}
              </Svg>
            </View>
          ) : null}
        </Pressable>
      </View>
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
