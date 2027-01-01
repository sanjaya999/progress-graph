/**
 * Bars on the same paper as `LineGraph`: a dashed line to beat with its sentence, and a dashed bar
 * around the last one for where it should end. A finger picks a bar. `graph` comes from `buildBarGraph`.
 */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { BarGraph as Graph } from '../../lib/graph';
import { useTheme } from '../../lib/theme';
import { GUTTER } from '../../lib/tokens';
import { usePlotTouch } from '../charts';
import { PlotText, Stop } from './LineGraph';

const ABOVE = 26;
const BELOW = 26;
/** How strongly the bars that are not chosen show. */
const RESTING = 0.4;

export function BarGraph({
  graph,
  selected,
  onSelect,
  spoken,
  tone,
  level,
  date,
  sentence,
}: {
  graph: Graph;
  /** The bar under the finger; null for the last. */
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** The whole graph in one sentence, for a screen reader. */
  spoken: string;
  tone: string;
  /** A level's number, such as "5k". */
  level: (value: number) => string;
  /** A bar's date, such as "Oct 12" or "This week". */
  date: (index: number) => string;
  /** The words on the dashed line. */
  sentence?: string;
}) {
  const { box, count, slot, y } = graph;
  const at = selected === null ? count - 1 : Math.min(selected, count - 1);
  const offset = box.top - ABOVE;
  const height = box.bottom - box.top + ABOVE + BELOW;
  const touch = usePlotTouch(
    (x) => Math.max(0, Math.min(count - 1, Math.floor((x - box.left) / slot))),
    at < count - 1 ? at : null,
    onSelect,
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.plot, { top: offset, height }]} {...touch}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Bars graph={graph} at={at} tone={tone} offset={offset} height={height} />
        {graph.levels.map((line) => (
          <PlotText key={line.value} style={{ left: box.numbers, top: line.y - offset - 8 }}>
            {level(line.value)}
          </PlotText>
        ))}
        {graph.stops.map((stop) => (
          <Stop key={stop.index} x={stop.x} top={box.bottom - offset + 8} text={date(stop.index)} width={70} />
        ))}
        {sentence && graph.target !== null ? (
          <PlotText color={tone} style={[styles.sentence, { left: GUTTER, top: y(graph.target) - offset - 24 }]}>
            {sentence}
          </PlotText>
        ) : null}
      </View>
    </View>
  );
}

const Bars = memo(function Bars({ graph: { box, bars, paths }, at, tone, offset, height }: { graph: Graph; at: number; tone: string; offset: number; height: number }) {
  const { colors } = useTheme();
  const others = bars.filter((_, index) => index !== at).join('');
  return (
    <Svg width={box.width} height={height} viewBox={`0 ${offset} ${box.width} ${height}`}>
      <Path d={paths.paper} stroke={colors.ink} strokeOpacity={0.11} />
      {paths.forecast ? <Path d={paths.forecast} fill={tone} fillOpacity={0.12} stroke={tone} strokeWidth={1.75} strokeDasharray="4 4" /> : null}
      {others ? <Path d={others} fill={tone} fillOpacity={RESTING} /> : null}
      {bars[at] ? <Path d={bars[at]} fill={tone} /> : null}
      {paths.target ? <Path d={paths.target} stroke={tone} strokeOpacity={0.75} strokeWidth={1.25} strokeDasharray="5 5" /> : null}
    </Svg>
  );
});

const styles = StyleSheet.create({
  plot: { position: 'absolute', left: 0, right: 0 },
  sentence: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
