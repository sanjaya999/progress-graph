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
/** A level this close to the dashed line leaves its number out. */
const NUMBER_ROOM = 16;

export function BarGraph({
  graph,
  selected,
  onSelect,
  spoken,
  tone,
  level,
  date,
  sentence,
  number,
  rest = graph.count - 1,
  quiet,
  bright,
  under,
}: {
  graph: Graph;
  /** The bar under the finger; null for the one at rest. */
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** The whole graph in one sentence, for a screen reader. */
  spoken: string;
  tone: string;
  /** A level's number, such as "5k"; null for none. */
  level: (value: number) => string | null;
  /** A bar's date, such as "Oct 12" or "This week". */
  date: (index: number) => string;
  /** The words on the dashed line. */
  sentence?: string;
  /** Its value, beside the plot. */
  number?: string;
  /** The bar that shows while there is no finger; the last unless given. */
  rest?: number;
  /** The numbers and dates, where the theme's gray is too pale: `quietOn(stage, colors)`. */
  quiet?: string;
  /** Bars at full strength while no finger is on the graph, such as the days that reached a goal; only the one at rest unless given. */
  bright?: readonly boolean[];
  /** A word under `number`, such as "goal". */
  under?: string;
}) {
  const { colors } = useTheme();
  const { box, count, slot, y } = graph;
  const at = selected === null ? rest : Math.min(selected, count - 1);
  const offset = box.top - ABOVE;
  const height = box.bottom - box.top + ABOVE + BELOW;
  const touch = usePlotTouch(
    (x) => Math.max(0, Math.min(count - 1, Math.floor((x - box.left) / slot))),
    at === rest ? null : at,
    onSelect,
  );
  // Where every bar has a name, that of the lit one stands out.
  const lit = (index: number) => index === at && graph.stops.length === count;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.plot, { top: offset, height }]} {...touch}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Bars graph={graph} at={at} bright={selected === null ? bright : undefined} tone={tone} offset={offset} height={height} />
        {graph.levels.map((line) => {
          const text = level(line.value);
          // The dashed line's own number takes the place.
          const below = graph.target === null ? 0 : line.y - y(graph.target);
          const taken = number !== undefined && graph.target !== null && below > -NUMBER_ROOM && below < (under ? 30 : NUMBER_ROOM);
          return text === null || taken ? null : (
            <PlotText key={line.value} color={quiet} style={{ left: box.numbers, top: line.y - offset - 8 }}>
              {text}
            </PlotText>
          );
        })}
        {graph.stops.map((stop) => (
          <Stop key={stop.index} x={stop.x} top={box.bottom - offset + 8} text={date(stop.index)} width={70} color={lit(stop.index) ? colors.ink : quiet} strong={lit(stop.index)} />
        ))}
        {number !== undefined && graph.target !== null ? (
          <PlotText color={tone} style={[styles.number, { left: box.numbers, top: y(graph.target) - offset - 10 }]}>
            {number}
          </PlotText>
        ) : null}
        {under && number !== undefined && graph.target !== null ? (
          <PlotText color={tone} style={[styles.under, { left: box.numbers, top: y(graph.target) - offset + 5 }]}>
            {under}
          </PlotText>
        ) : null}
        {sentence && graph.target !== null ? (
          <PlotText color={tone} style={[styles.sentence, { left: GUTTER, top: y(graph.target) - offset - 24 }]}>
            {sentence}
          </PlotText>
        ) : null}
      </View>
    </View>
  );
}

const Bars = memo(function Bars({ graph: { box, bars, paths }, at, bright, tone, offset, height }: { graph: Graph; at: number; bright?: readonly boolean[]; tone: string; offset: number; height: number }) {
  const { colors } = useTheme();
  const isLit = (index: number) => (bright ? bright[index] : index === at);
  const others = bars.filter((_, index) => !isLit(index)).join('');
  const lit = bars.filter((_, index) => isLit(index)).join('');
  return (
    <Svg width={box.width} height={height} viewBox={`0 ${offset} ${box.width} ${height}`}>
      <Path d={paths.paper} stroke={colors.ink} strokeOpacity={0.11} />
      {paths.forecast ? <Path d={paths.forecast} fill={tone} fillOpacity={0.12} stroke={tone} strokeWidth={1.75} strokeDasharray="4 4" /> : null}
      {others ? <Path d={others} fill={tone} fillOpacity={RESTING} /> : null}
      {lit ? <Path d={lit} fill={tone} /> : null}
      {paths.target ? <Path d={paths.target} stroke={tone} strokeOpacity={0.75} strokeWidth={1.25} strokeDasharray="5 5" /> : null}
    </Svg>
  );
});

const styles = StyleSheet.create({
  plot: { position: 'absolute', left: 0, right: 0 },
  sentence: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  number: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  under: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
