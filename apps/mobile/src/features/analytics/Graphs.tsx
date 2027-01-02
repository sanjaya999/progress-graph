/** Momentum and the weekdays in one card with two tabs, over the same range. */
import { computeWeekdayPattern } from '@progress-graph/core';
import type { AnalyticsRange, MomentumPoint } from '@progress-graph/core';
import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { BarGraph } from '../../components/graph/BarGraph';
import { GraphCard, RangeRow, useCardWidth } from '../../components/graph/GraphCard';
import { LineGraph } from '../../components/graph/LineGraph';
import { axisDate, useSelection } from '../../components/graph/shared';
import { TextTabs } from '../../components/TextTabs';
import { T } from '../../components/ui';
import { percentText, weekdayGraph, weekdayHeadline, weekdaysOf } from '../../lib/analyticsView';
import { formatNumber, shortDate } from '../../lib/format';
import { axisNumber, gainText, momentumHeadline, momentumOf, paceText, targetSentence } from '../../lib/momentum';
import { yearOf } from '../../lib/nutritionView';
import { useTheme } from '../../lib/theme';
import { quietOn } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';
import type { Span } from './useAnalytics';

const TABS = [
  { value: 'momentum', label: 'Momentum' },
  { value: 'weekdays', label: 'Weekdays' },
] as const;
export const RANGES: ReadonlyArray<{ value: AnalyticsRange; label: string; spoken: string }> = [
  { value: '7d', label: '7D', spoken: '7 days' },
  { value: '30d', label: '30D', spoken: '30 days' },
  { value: '90d', label: '90D', spoken: '90 days' },
  { value: 'all', label: 'All', spoken: 'All time' },
];
const spoken = (range: AnalyticsRange) => RANGES.find((option) => option.value === range)!.spoken;

/** A card without a graph holds only its headline and the ranges. */
const BARE = 148;
const WEEKDAYS_HEIGHT = 404;
/** On narrower cards the sentence on the target's line is set a little smaller. */
const ROOMY = 350;

interface GraphsProps {
  today: string;
  /** Undefined while nothing is loaded. */
  span: Span | undefined;
  /** The chosen range, which may still load. */
  range: AnalyticsRange;
  onRange: (range: AnalyticsRange) => void;
  /** The last 90 days, for the pace of the last weeks. */
  recent: readonly MomentumPoint[] | undefined;
  /** Points of answers the server does not have yet. */
  unsent: number;
  tint: Tint;
}

export const Graphs = memo(function Graphs(props: GraphsProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('momentum');
  const { span } = props;
  const scored = span?.data.points.some((point) => point.completionRate !== null);
  return (
    <View style={styles.part}>
      <TextTabs label="Graph" size={22} options={TABS} value={tab} onChange={setTab} color={props.tint.tone} />
      <View style={styles.card}>
        {!span || !scored ? <Bare {...props} tab={tab} /> : tab === 'momentum' ? <Momentum {...props} span={span} /> : <Weekdays {...props} span={span} />}
      </View>
    </View>
  );
});

type LoadedProps = GraphsProps & { span: Span };

function useRanges({ range, onRange, tint }: GraphsProps) {
  const { colors } = useTheme();
  return <RangeRow options={RANGES} value={range} onChange={onRange} color={tint.tone} quiet={quietOn(tint.stage, colors)} />;
}

function Momentum(props: LoadedProps) {
  const { today, span, recent, unsent, tint } = props;
  const ranges = useRanges(props);
  const width = useCardWidth();
  const { points } = span.data;
  const view = useMemo(() => momentumOf({ points, recent: recent ?? points, unsent, width }), [points, recent, unsent, width]);
  const { selected, onSelect } = useSelection(view);
  const dated = (dateKey: string) => shortDate(dateKey) + yearOf(dateKey, today);
  const { figure, unit, beside } = momentumHeadline(view, points, selected, dated);
  const note = width < ROOMY ? 14 : 15;
  const sentence = targetSentence(view, dated, width - 70, note);
  return (
    <>
      <GraphCard label="Momentum graph" stage={tint.stage} tone={tint.tone} figure={figure} unit={unit} beside={beside} ranges={ranges}>
        <LineGraph
          graph={view.graph}
          values={view.values}
          selected={selected}
          onSelect={onSelect}
          spoken={`Momentum, ${spoken(span.range)}. ${figure}, ${beside}. ${sentence}.`}
          tone={tint.tone}
          stage={tint.stage}
          level={axisNumber}
          date={(index) => axisDate(points[index].periodKey, today)}
          target={{ label: sentence, number: axisNumber(view.target) }}
          endDate={view.reaches ? shortDate(view.reaches) : undefined}
          note={note}
        />
      </GraphCard>
      <Foot title={gainText(view.values, span.range)}>{paceText(view.pace)}</Foot>
    </>
  );
}

function Weekdays(props: LoadedProps) {
  const { span, tint } = props;
  const { colors } = useTheme();
  const ranges = useRanges(props);
  const width = useCardWidth();
  const { points, weekdayPattern } = span.data;
  const view = useMemo(() => weekdaysOf(weekdayPattern ?? computeWeekdayPattern(points), points), [points, weekdayPattern]);
  const graph = useMemo(() => (view ? weekdayGraph(view, width) : null), [view, width]);
  const { selected, onSelect } = useSelection(view);
  if (!view || !graph) return null;
  const { figure, unit, beside } = weekdayHeadline(view, selected);
  const { costs } = view;
  const several = view.days.filter((day) => day.score !== null).length > 1;
  return (
    <>
      <GraphCard label="Weekdays graph" stage={tint.stage} tone={tint.tone} figure={figure} unit={unit} beside={beside} height={WEEKDAYS_HEIGHT} ranges={ranges}>
        <BarGraph
          graph={graph}
          selected={selected}
          onSelect={onSelect}
          rest={view.best}
          spoken={`Weekdays, ${spoken(span.range)}. ${view.days.map((day) => `${day.name} ${percentText(day.score)}`).join(', ')}. ${percentText(view.average)} on average.`}
          tone={tint.tone}
          quiet={quietOn(tint.stage, colors)}
          level={(value) => (value % 50 ? null : `${value}%`)}
          date={(index) => view.days[index].name.slice(0, 3)}
          number={percentText(view.average)}
        />
      </GraphCard>
      {!several ? (
        <Foot title="One weekday so far">More days show which is the hardest</Foot>
      ) : costs ? (
        <Foot title={`${costs.name} costs you the most`}>{`About ${formatNumber(costs.points)} ${costs.points === 1 ? 'point' : 'points'} every ${costs.name}`}</Foot>
      ) : (
        <Foot title="No day costs you points">Everything was done</Foot>
      )}
    </>
  );
}

/** Before anything was scored in the range, or loaded. */
function Bare({ tab, ...props }: GraphsProps & { tab: string }) {
  const { span, tint, unsent } = props;
  const ranges = useRanges(props);
  const momentum = tab === 'momentum';
  const index = span?.data.points.at(-1)?.index;
  return (
    <>
      <GraphCard
        label={momentum ? 'Momentum graph' : 'Weekdays graph'}
        stage={tint.stage}
        tone={tint.tone}
        figure={momentum && index !== undefined ? formatNumber(Math.round(index + unsent)) : '—'}
        unit={momentum ? 'momentum' : 'weekdays'}
        beside=" "
        height={BARE}
        ranges={ranges}
      />
      <Foot title={!span ? 'Nothing loaded yet' : `Nothing scored ${span.range === 'all' ? 'yet' : `in ${spoken(span.range)}`}`}>
        {span ? 'An answer on Today starts the graph' : 'Pull down to try again'}
      </Foot>
    </>
  );
}

/** The tile that ends a graph's card. */
function Foot({ title, children }: { title: string; children: ReactNode }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={[styles.foot, { backgroundColor: surfaces.card }]}>
      <T maxFontSizeMultiplier={1.3} style={styles.title}>
        {title}
      </T>
      <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.sub}>
        {children}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  part: { paddingTop: SPACE.xl },
  card: { paddingTop: SPACE.sm },
  foot: {
    minHeight: 66,
    justifyContent: 'center',
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingHorizontal: SPACE.xl,
    paddingVertical: SPACE.md,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  sub: { fontSize: 14, lineHeight: 19 },
});
