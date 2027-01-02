/** What happened along a walk: pace or speed, height, and every kilometre, under one row of words. */
import { memo, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { GraphCard, useCardWidth } from '../../../components/graph/GraphCard';
import { LineGraph } from '../../../components/graph/LineGraph';
import { TextTabs } from '../../../components/TextTabs';
import { T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme, useTint } from '../../../lib/theme';
import { mix, quietOn } from '../../../lib/tint';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { ALONG_HEIGHT, alongGraph, alongValue, alongWords, kmAt, seriesOf, splitRows } from '../../../lib/walk/along';
import type { Along, Way } from '../../../lib/walk/along';
import type { KmSplit } from '../../../lib/walk/types';
import { isNarrowCard, paceClock, shortBeside } from '../../../lib/walk/view';

/** A card without a graph holds only its headline. */
const BARE = 104;
type Card = 'rate' | 'height' | 'splits';

export const AlongCard = memo(function AlongCard({ way, ride, pace, climbM, usual, splits, picked, onPick }: {
  way: Way;
  ride: boolean;
  /** Of the whole walk, in seconds a km. */
  pace: number | null;
  climbM: number;
  /** That of the other walks; null without any. */
  usual: number | null;
  splits: readonly KmSplit[];
  /** The place under the finger, 0 to 80; null at rest. */
  picked: number | null;
  onPick: (index: number | null) => void;
}) {
  const tint = useTint();
  const width = useCardWidth();
  const { fontScale } = useWindowDimensions();
  const [card, setCard] = useState<Card>('rate');
  const tabs = useMemo(
    () => [{ value: 'rate' as Card, label: ride ? 'Speed' : 'Pace' }, { value: 'height' as Card, label: 'Height' }, ...(splits.length ? [{ value: 'splits' as Card, label: 'Every km' }] : [])],
    [ride, splits.length],
  );
  const kind: Along = card === 'height' ? 'height' : ride ? 'speed' : 'pace';
  const series = useMemo(() => seriesOf(way, kind), [way, kind]);
  const drawn = useMemo(() => alongGraph(series, kind, { width, distanceM: way.distanceM, usual }), [series, kind, width, way, usual]);
  const at = drawn ? picked : null;
  const { figure, unit, beside } = alongWords(kind, series, way, { pace, climbM, usual }, at);

  return (
    <View>
      <TextTabs
        label="Along the way"
        size={22}
        options={tabs}
        value={card}
        onChange={(next) => {
          onPick(null);
          setCard(next);
        }}
      />
      <View style={styles.card}>
        {card === 'splits' ? (
          <Splits splits={splits} ride={ride} />
        ) : (
          <GraphCard label="Along the way" stage={tint.stage} tone={tint.tone} figure={figure} unit={unit} beside={shortBeside(beside, isNarrowCard(width, fontScale))} height={drawn ? ALONG_HEIGHT : BARE}>
            {drawn ? (
              <LineGraph
                graph={drawn.graph}
                values={drawn.values}
                selected={at}
                onSelect={(index) => {
                  if (index !== null && picked === null) haptics.tap();
                  onPick(index);
                }}
                spoken={`${{ pace: 'Pace', speed: 'Speed', height: 'Height' }[kind]} along the walk. ${figure} ${unit}, ${beside}. From ${alongValue(Math.min(...series), kind)} to ${alongValue(Math.max(...series), kind)}.`}
                tone={tint.tone}
                stage={tint.stage}
                level={(value) => (kind === 'height' ? `${alongValue(value, kind)} m` : kind === 'speed' ? String(Math.round(value)) : value ? alongValue(value, kind) : '')}
                date={(index) => kmAt(index, series.length, way.distanceM)}
                target={kind === 'pace' && usual !== null ? { label: 'Your usual', number: paceClock(usual) } : undefined}
                note={14}
              />
            ) : null}
          </GraphCard>
        )}
      </View>
    </View>
  );
});

function Splits({ splits, ride }: { splits: readonly KmSplit[]; ride: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const rows = useMemo(() => splitRows(splits), [splits]);
  const fastest = rows.find((row) => row.isFastest);
  const quiet = quietOn(tint.stage, colors);
  const resting = mix(tint.stage, tint.tone, 0.42);
  return (
    <View style={[styles.splits, { backgroundColor: tint.stage }]}>
      {rows.map(({ name, length, isFastest, paceSecPerKm, climb }) => {
        const rate = ride ? (paceSecPerKm > 0 ? (3600 / paceSecPerKm).toFixed(1) : '–') : paceClock(paceSecPerKm);
        return (
          <View key={name} accessible accessibilityLabel={`${name}, ${ride ? `${rate} km/h` : `${rate} a km`}, ${climb}${isFastest ? ', the fastest' : ''}`} style={styles.split}>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} style={styles.km}>
              {name}
            </T>
            <View style={styles.bars}>
              <View style={[styles.bar, { width: `${Math.round(length * 100)}%`, backgroundColor: isFastest ? tint.tone : resting }]} />
            </View>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} style={styles.rate}>
              {rate}
            </T>
            <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={quiet} style={styles.climb}>
              {climb}
            </T>
          </View>
        );
      })}
      <T maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.best}>
        {fastest ? `${fastest.name} was the fastest` : ride ? 'in km/h, with the climb' : 'time a km, with the climb'}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingTop: SPACE.sm },
  splits: {
    marginHorizontal: SPACE.lg,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
    paddingBottom: 14,
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  split: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  km: { width: 56, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  bars: { flex: 1 },
  bar: { height: 18, borderRadius: RADIUS.pill },
  rate: { width: 52, textAlign: 'right', fontSize: 17, lineHeight: 23, fontWeight: '700' },
  climb: { width: 46, textAlign: 'right', fontSize: 14, lineHeight: 19 },
  best: { paddingTop: 6, fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
