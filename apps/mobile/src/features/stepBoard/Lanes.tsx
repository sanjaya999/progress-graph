/** Who walked how much as lanes, longest first, each ending in a face. */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { laneOf } from '../../lib/stepBoard/lanes';
import { useTheme, useTint } from '../../lib/theme';
import { mix, quietLook } from '../../lib/tint';
import { RADIUS } from '../../lib/tokens';
import { Face } from '../social/Face';
import { placeLabel } from './parts';
import type { Placed } from './parts';

const LANE = 44;
const FACE = 34;

/** `isOnStage`: they lie on the theme's own color, not on a gray card. */
export const Lanes = memo(function Lanes({ rows, width, isOnStage = false }: { rows: readonly Placed[]; width: number; isOnStage?: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const most = Math.max(0, ...rows.map((row) => row.steps));
  const disc = isOnStage ? mix(tint.stage, tint.tone, 0.38) : mix(quietLook(colors).fill, colors.ink, 0.14);
  const others = isOnStage ? mix(tint.stage, tint.tone, 0.22) : quietLook(colors).fill;
  return (
    <View style={styles.lanes}>
      {rows.map((row, index) => {
        const shown = row.isMe ? 'You' : row.name;
        const lane = laneOf({ ...row, name: shown }, most, width);
        const [fill, ink] = row.isMe ? [tint.tone, tint.onTone] : [others, colors.ink];
        const words = (color: string) => (
          <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={color} style={styles.name}>
            <T maxFontSizeMultiplier={1.1} color={color} style={styles.rank}>
              {row.rank}
            </T>
            {`   ${shown}`}
          </T>
        );
        return (
          // Strangers come without an id, and nothing in a row is kept between readings.
          <View key={index} accessible accessibilityLabel={placeLabel(row)} style={styles.row}>
            <View style={[styles.lane, { width: lane.width, backgroundColor: fill }]}>
              <View style={styles.inside}>{lane.isInside ? words(ink) : null}</View>
              {row.avatarUrl ? (
                <Face person={row} size={FACE} />
              ) : (
                <View style={[styles.face, { backgroundColor: row.isMe ? tint.onTone : disc }]}>
                  <T allowFontScaling={false} color={row.isMe ? tint.tone : colors.ink} style={styles.letter}>
                    {[...row.name.trim()][0]?.toUpperCase() ?? '·'}
                  </T>
                </View>
              )}
            </View>
            {lane.isInside ? null : <View style={styles.beside}>{words(colors.ink)}</View>}
            <T numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.steps}>
              {formatNumber(row.steps)}
            </T>
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  lanes: { gap: 6 },
  row: { height: 48, flexDirection: 'row', alignItems: 'center' },
  lane: { height: LANE, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 5, borderRadius: RADIUS.pill },
  inside: { flex: 1, paddingLeft: 16 },
  face: { width: FACE, height: FACE, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  name: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  rank: { fontSize: 16, lineHeight: 24, fontWeight: '700' },
  beside: { flexShrink: 1, marginLeft: 10 },
  steps: { marginLeft: 9, fontSize: 16, lineHeight: 24, fontWeight: '700' },
});
