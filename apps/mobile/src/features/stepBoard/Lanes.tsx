/** Who walked how much: place, face, name and steps in fixed columns, and a bar under the name for how far that is. */
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { shareOf } from '../../lib/stepBoard/lanes';
import { useTheme, useTint } from '../../lib/theme';
import { mix, quietLook } from '../../lib/tint';
import { RADIUS } from '../../lib/tokens';
import { Face } from '../social/Face';
import { placeLabel } from './parts';
import type { Placed } from './parts';

const FACE = 42;
const BAR = 8;

/** `isOnStage`: they lie on the theme's own color, not on a gray card. */
export const Lanes = memo(function Lanes({ rows, isOnStage = false }: { rows: readonly Placed[]; isOnStage?: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const most = Math.max(0, ...rows.map((row) => row.steps));
  const quiet = quietLook(colors).fill;
  const track = isOnStage ? mix(tint.stage, tint.tone, 0.14) : quiet;
  const others = isOnStage ? mix(tint.stage, tint.tone, 0.52) : mix(quiet, colors.ink, 0.34);
  const disc = isOnStage ? mix(tint.stage, tint.tone, 0.3) : mix(quiet, colors.ink, 0.14);
  // Ranks of one list take the same room, so that the faces stand under each other.
  const digits = Math.max(1, ...rows.map((row) => String(row.rank).length));
  return (
    <View>
      {rows.map((row, index) => {
        const color = row.isMe ? tint.tone : colors.ink;
        return (
          // Strangers come without an id, and nothing in a row is kept between readings.
          <View key={index} accessible accessibilityLabel={placeLabel(row)} style={styles.row}>
            <T numberOfLines={1} maxFontSizeMultiplier={1.1} color={color} style={[styles.rank, { width: 16 + digits * 10 }]}>
              {row.rank}
            </T>
            {row.avatarUrl ? (
              <Face person={row} size={FACE} />
            ) : (
              <View style={[styles.face, { backgroundColor: row.isMe ? tint.tone : disc }]}>
                <T allowFontScaling={false} color={row.isMe ? tint.onTone : colors.ink} style={styles.letter}>
                  {[...row.name.trim()][0]?.toUpperCase() ?? '·'}
                </T>
              </View>
            )}
            <View style={styles.what}>
              <View style={styles.words}>
                <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={color} style={[styles.name, row.isMe && styles.strong]}>
                  {row.isMe ? 'You' : row.name}
                </T>
                <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={color} style={styles.steps}>
                  {formatNumber(row.steps)}
                </T>
              </View>
              <View style={[styles.bar, { backgroundColor: track }]}>
                <View style={[styles.bar, { width: `${shareOf(row.steps, most) * 100}%`, minWidth: row.steps > 0 ? BAR : 0, backgroundColor: row.isMe ? tint.tone : others }]} />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { minHeight: 62, flexDirection: 'row', alignItems: 'center' },
  rank: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  face: { width: FACE, height: FACE, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  what: { flex: 1, marginLeft: 14, gap: 6 },
  words: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  name: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: '500' },
  strong: { fontWeight: '700' },
  steps: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  bar: { height: BAR, borderRadius: RADIUS.pill },
});
