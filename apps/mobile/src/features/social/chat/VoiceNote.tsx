/** A voice note: play, its waveform to seek in, how long it is, and the speed. */
import { Pause, Play, RotateCw } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics, toast } from '../../../lib/haptics';
import { useMediaUri } from '../../../lib/social';
import type { ChatMedia } from '../../../lib/social';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { wavePath } from '../geometry';
import { duration } from '../when';
import type { BubbleColors } from './bubble';
import { nextRate, seekVoice, toggleVoice, usePlayback } from './player';

const WAVE = { width: 148, height: 28, stroke: 2.2 } as const;
const FLAT = Array.from({ length: 32 }, () => 2);

export const VoiceNote = memo(function VoiceNote({ media, colors, onLongPress }: { media: ChatMedia; colors: BubbleColors; onLongPress: () => void }) {
  const { uri, failed, retry } = useMediaUri(media);
  const playback = usePlayback(media.id);
  const total = media.seconds ?? 0;
  const position = playback?.position ?? 0;
  const played = total > 0 ? Math.min(1, position / total) : 0;
  const path = useMemo(() => wavePath(media.waveform?.length ? media.waveform : FLAT, WAVE.width, WAVE.height, WAVE.stroke), [media.waveform]);

  const press = () => {
    if (failed) return retry();
    if (!uri) return;
    haptics.tap();
    toggleVoice(media.id, uri).catch((error: unknown) => toast(errorMessage(error), { alert: true }));
  };
  const Icon = failed ? RotateCw : playback?.playing ? Pause : Play;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={failed ? 'Voice note didn’t load, tap to try again' : `${playback?.playing ? 'Pause' : 'Play'} voice note, ${duration(total)}`}
        onPress={press}
        onLongPress={onLongPress}
        hitSlop={6}
        style={({ pressed }) => [styles.play, { borderColor: colors.ink2, opacity: !uri && !failed ? 0.45 : pressed ? 0.6 : 1 }]}
      >
        <Icon size={18} color={colors.ink} fill={failed ? 'none' : colors.ink} />
      </Pressable>
      <View style={{ gap: 2 }}>
        <Pressable
          accessible={false}
          onLongPress={onLongPress}
          onPress={(event) => (playback && total > 0 ? seekVoice(media.id, Math.min(1, Math.max(0, event.nativeEvent.locationX / WAVE.width)) * total) : press())}
          hitSlop={{ top: 6, bottom: 2 }}
        >
          <View pointerEvents="none" style={{ width: WAVE.width, height: WAVE.height }}>
            <Wave d={path} color={colors.ink2} faint />
            <View style={[StyleSheet.absoluteFill, { width: WAVE.width * played, overflow: 'hidden' }]}>
              <Wave d={path} color={colors.ink} />
            </View>
          </View>
        </Pressable>
        <View style={styles.foot}>
          <T variant="caption" color={colors.ink2} style={styles.small}>
            {duration(playback ? position : total)}
          </T>
          {playback ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${playback.rate} times`} hitSlop={10} onPress={nextRate} style={[styles.rate, { borderColor: colors.ink2 }]}>
              <T variant="caption" color={colors.ink} style={styles.small}>{`${playback.rate}×`}</T>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
});

const Wave = memo(function Wave({ d, color, faint = false }: { d: string; color: string; faint?: boolean }) {
  return (
    <Svg width={WAVE.width} height={WAVE.height}>
      <Path d={d} stroke={color} strokeOpacity={faint ? 0.5 : 1} strokeWidth={WAVE.stroke} strokeLinecap="round" fill="none" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingVertical: 2 },
  play: { width: 40, height: 40, borderRadius: RADIUS.pill, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 18 },
  rate: { borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: 7 },
  small: { fontSize: 11.5, lineHeight: 15, fontWeight: '600' },
});
