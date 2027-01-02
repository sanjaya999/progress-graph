/** Steps over time: the week as a race against the one before, or thirty days against the goal, with three facts under it. */
import { memo, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { usePlotTouch } from '../../../components/charts';
import { BarGraph } from '../../../components/graph/BarGraph';
import { GraphCard, RangeRow, useCardWidth } from '../../../components/graph/GraphCard';
import { PlotText, Stop } from '../../../components/graph/LineGraph';
import { useSelection } from '../../../components/graph/shared';
import { buildBarGraph, cardBox } from '../../../lib/graph';
import type { GraphBox } from '../../../lib/graph';
import { useTheme, useTint } from '../../../lib/theme';
import { quietOn } from '../../../lib/tint';
import { GUTTER, RADIUS } from '../../../lib/tokens';
import { dated, inThousands, isNarrowCard, monthHeadline, raceDay, raceGraph, raceHeadline, raceSentence, shortBeside, stepFacts, stepMonth, weekRace } from '../../../lib/walk/view';
import type { StepDays, WeekRace } from '../../../lib/walk/view';
import { Tiles } from '../Tiles';

type Span = 'week' | 'month';
const SPANS: ReadonlyArray<{ value: Span; label: string; spoken: string }> = [
  { value: 'week', label: 'Week', spoken: 'This week' },
  { value: 'month', label: '30 days', spoken: '30 days' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Sizes a level of the thirty days may have. */
const STEPS = [200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000];
/** Dates under today, and one, two and three weeks before it. */
const STOPS = [29, 22, 15, 8];

export const StepsCard = memo(function StepsCard({ days, goal, today }: { days: StepDays; goal: number; today: string }) {
  const { colors } = useTheme();
  const tint = useTint();
  const width = useCardWidth();
  const { fontScale } = useWindowDimensions();
  const [span, setSpan] = useState<Span>('week');
  const quiet = quietOn(tint.stage, colors);
  const box = useMemo(() => cardBox(width), [width]);

  const race = useMemo(() => weekRace(days, goal, today), [days, goal, today]);
  const month = useMemo(() => stepMonth(days, today), [days, today]);
  const bars = useMemo(
    () => buildBarGraph({ box, values: month.values, target: goal, forecast: goal, steps: STEPS, stops: STOPS, bar: { gap: 1.2, round: 3 } }),
    [box, month, goal],
  );
  const facts = useMemo(() => stepFacts(days, goal, today), [days, goal, today]);

  const isWeek = span === 'week';
  const { selected, onSelect } = useSelection(isWeek ? race : month);
  const { figure, unit, beside } = isWeek ? raceHeadline(race, selected) : monthHeadline(month, goal, selected);
  return (
    <>
      <GraphCard
        label="Steps graph"
        stage={tint.stage}
        tone={tint.tone}
        figure={figure}
        unit={unit}
        beside={shortBeside(beside, isNarrowCard(width, fontScale))}
        ranges={<RangeRow options={SPANS} value={span} onChange={setSpan} color={tint.tone} quiet={quiet} />}
      >
        {isWeek ? (
          <WeekGraph race={race} box={box} selected={selected} onSelect={onSelect} spoken={`Steps this week. ${figure} ${unit}, ${beside}. ${raceSentence(race)}.`} quiet={quiet} />
        ) : (
          <BarGraph
            graph={bars}
            selected={selected}
            onSelect={onSelect}
            spoken={`Steps, 30 days. ${figure} ${unit}, ${beside}. ${facts[2].value} reached the goal.`}
            tone={tint.tone}
            level={(value) => (value ? inThousands(value) : '0')}
            date={(index) => (index === 29 ? 'Today' : dated(month.keys[index]))}
            number={inThousands(goal)}
            under="goal"
            quiet={quiet}
            bright={month.values.map((steps) => goal > 0 && steps >= goal)}
          />
        )}
      </GraphCard>
      <Tiles facts={facts} />
    </>
  );
});

const ABOVE = 26;
const BELOW = 26;
const HEAD = 19;
const END = 15;

/** The week climbing toward seven goals, last week dotted beside it, and where it is heading. */
function WeekGraph({ race, box, selected, onSelect, spoken, quiet }: { race: WeekRace; box: GraphBox; selected: number | null; onSelect: (index: number | null) => void; spoken: string; quiet: string }) {
  const { colors } = useTheme();
  const tint = useTint();
  const graph = useMemo(() => raceGraph(race, box), [race, box]);
  const { x, y, paths, name } = graph;
  const at = selected === null ? race.today : Math.min(selected, race.today);
  const isPicked = at < race.today;
  const offset = box.top - ABOVE;
  const height = box.bottom - box.top + ABOVE + BELOW;
  const touch = usePlotTouch((place) => raceDay(place, box, race.today), isPicked ? at : null, onSelect);
  const top = (value: number) => value - offset;
  const dots = race.run.slice(0, at).map((total, day) => `M${x(day) - 3.5} ${y(total)}a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0`).join('');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={spoken} style={[styles.plot, { top: offset, height }]} {...touch}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={box.width} height={height} viewBox={`0 ${offset} ${box.width} ${height}`}>
          <Path d={paths.paper} stroke={colors.ink} strokeOpacity={0.11} />
          <Path d={paths.area(at)} fill={tint.tone} fillOpacity={0.16} />
          <Path d={paths.aim} stroke={tint.tone} strokeOpacity={0.75} strokeWidth={1.25} strokeDasharray="5 5" />
          {paths.before ? <Path d={paths.before} fill="none" stroke={colors.ink} strokeOpacity={0.75} strokeWidth={2} strokeLinecap="round" strokeDasharray="0.1 5" /> : null}
          {isPicked ? <Path d={paths.after(at)} fill="none" stroke={colors.ink} strokeOpacity={0.28} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" /> : null}
          {paths.ahead ? <Path d={paths.ahead} fill="none" stroke={tint.tone} strokeOpacity={isPicked ? 0.35 : 1} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="3 7" /> : null}
          <Path d={paths.until(at)} fill="none" stroke={colors.ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          {dots ? <Path d={dots} fill={colors.ink} stroke={tint.stage} strokeWidth={3} /> : null}
        </Svg>
        {race.end !== null ? (
          <View style={[styles.end, { opacity: isPicked ? 0.35 : 1, borderColor: tint.tone, backgroundColor: tint.stage, left: x(6) - END / 2, top: top(y(race.end)) - END / 2 }]} />
        ) : null}
        <View style={[styles.head, { borderColor: tint.stage, backgroundColor: colors.ink, left: x(at) - HEAD / 2, top: top(y(race.run[at])) - HEAD / 2 }]} />
        {graph.levels.filter((level) => level.labelled).map((level) => (
          <PlotText key={level.value} color={quiet} style={{ left: box.numbers, top: top(level.y) - 8 }}>
            {level.value ? inThousands(level.value) : '0'}
          </PlotText>
        ))}
        <PlotText color={tint.tone} style={[styles.number, { left: box.numbers, top: top(y(race.aim)) - 10 }]}>
          {inThousands(race.aim)}
        </PlotText>
        <PlotText color={tint.tone} style={[styles.words, { left: GUTTER, top: top(y(race.aim)) + 4 }]}>
          {raceSentence(race)}
        </PlotText>
        {name ? (
          <PlotText color={quiet} style={[styles.words, { top: top(name.y) }, name.isRight ? { right: box.width - name.x } : { left: name.x }]}>
            Last week
          </PlotText>
        ) : null}
        {DAYS.map((day, index) => (
          <Stop key={day} x={x(index)} top={top(box.bottom) + 6} text={day} width={42} color={index === at ? colors.ink : quiet} strong={index === at} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { position: 'absolute', left: 0, right: 0 },
  head: { position: 'absolute', width: HEAD, height: HEAD, borderRadius: RADIUS.pill, borderWidth: 3 },
  end: { position: 'absolute', width: END, height: END, borderRadius: RADIUS.pill, borderWidth: 2.5 },
  number: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  words: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
