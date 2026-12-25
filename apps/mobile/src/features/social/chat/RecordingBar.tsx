/** What the composer shows while recording: the time, the voice as it comes in, and the way out. */
import { ChevronLeft, Trash2 } from 'lucide-react-native';
import { memo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { IconButton, T } from '../../../components/ui';
import { useTheme } from '../../../lib/theme';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { wavePath } from '../geometry';
import { duration } from '../when';
import { useLive } from './recorder';

const WAVE = { width: 116, height: 26, stroke: 2 } as const;
const BARS = 40;

export function RecordingBar({ hold, slide, onDelete }: { hold: boolean; slide: Animated.Value; onDelete: () => void }) {
  const { surfaces } = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: surfaces.sunken }]}>
      {hold ? null : <IconButton icon={Trash2} label="Delete recording" plain size={40} onPress={onDelete} />}
      <Meter padded={hold} />
      {hold ? <Hint slide={slide} /> : null}
    </View>
  );
}

function Meter({ padded }: { padded: boolean }) {
  const { colors } = useTheme();
  const { seconds, bars } = useLive();
  const levels = [...Array.from({ length: Math.max(0, BARS - bars.length) }, () => 0), ...bars];
  return (
    <View style={[styles.meter, padded && { paddingLeft: SPACE.lg }]}>
      <View style={[styles.dot, { backgroundColor: colors.miss }]} />
      <T variant="strong" accessibilityLabel={`Recording, ${duration(Math.floor(seconds))}`} style={{ minWidth: 38 }}>
        {duration(Math.floor(seconds))}
      </T>
      <Svg width={WAVE.width} height={WAVE.height}>
        <Path d={wavePath(levels, WAVE.width, WAVE.height, WAVE.stroke)} stroke={colors.ink} strokeWidth={WAVE.stroke} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** Drawn once, since the finger moves it. */
const Hint = memo(function Hint({ slide }: { slide: Animated.Value }) {
  const { colors } = useTheme();
  return (
    <Animated.View style={[styles.hint, { transform: [{ translateX: slide }] }]}>
      <ChevronLeft size={16} color={colors.ink2} />
      <T variant="label" numberOfLines={1}>
        Cancel
      </T>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  bar: { flex: 1, minHeight: 46, borderRadius: RADIUS.sheet - 5, flexDirection: 'row', alignItems: 'center', overflow: 'hidden', paddingHorizontal: SPACE.xs },
  meter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  dot: { width: 9, height: 9, borderRadius: RADIUS.pill },
  hint: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.md },
});
