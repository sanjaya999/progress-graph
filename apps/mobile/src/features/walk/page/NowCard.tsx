/** What to do next: start a walk, go back to the one being recorded, or decide about one the phone cut off. */
import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import type { ActiveWalkSnapshot } from '../../../../modules/walk-tracker';
import { MaterialSymbol } from '../../../components/MaterialSymbol';
import { T } from '../../../components/ui';
import { useTheme, useTint } from '../../../lib/theme';
import { quietLook } from '../../../lib/tint';
import { RADIUS, SPACE } from '../../../lib/tokens';
import { formatDistanceKm, formatWalkClock } from '../../../lib/walk/math';
import { keptWords } from '../../../lib/walk/view';

const LIVE: Record<ActiveWalkSnapshot['status'], string> = {
  recording: 'Walking now',
  paused: 'Paused',
  auto_paused: 'Paused by itself',
  permission_lost: 'Location permission needed',
};

export function StartButton({ isCalm, onPress }: { isCalm: boolean; onPress: () => void }) {
  const tint = useTint();
  const [fill, ink] = isCalm ? [tint.stage, tint.tone] : [tint.tone, tint.onTone];
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.start, { backgroundColor: fill, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <MaterialSymbol name="directionsWalk" filled color={ink} size={26} />
      <T maxFontSizeMultiplier={1.2} color={ink} style={styles.startName}>
        {isCalm ? 'Walk anyway' : 'Start walk'}
      </T>
    </Pressable>
  );
}

export function LiveCard({ walk, onOpen }: { walk: ActiveWalkSnapshot; onOpen: () => void }) {
  const tint = useTint();
  const word = LIVE[walk.status];
  const [far, time] = [formatDistanceKm(walk.distanceM), formatWalkClock(walk.movingMs)];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${word}, ${far}, ${time}. Open`}
      onPress={onOpen}
      style={({ pressed }) => [styles.live, { backgroundColor: tint.tone, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <MaterialSymbol name="directionsWalk" filled color={tint.onTone} size={28} />
      <View style={styles.fill}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={tint.onTone} style={styles.small}>
          {word}
        </T>
        <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={tint.onTone} style={styles.liveFigures}>
          {`${far}    ${time}`}
        </T>
      </View>
      <ChevronRight size={22} color={tint.onTone} strokeWidth={2.2} />
    </Pressable>
  );
}

export function KeptCard({ walk, isSaving, onResume, onFinish, onAllow }: { walk: ActiveWalkSnapshot; isSaving: boolean; onResume: () => void; onFinish: () => void; onAllow: () => void }) {
  const { colors, surfaces } = useTheme();
  const tint = useTint();
  const quiet = quietLook(colors);
  return (
    <View style={[styles.kept, { backgroundColor: surfaces.card }]}>
      <T maxFontSizeMultiplier={1.3} style={styles.keptTitle}>
        Your walk was kept
      </T>
      <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.keptText}>
        {keptWords(walk)}
      </T>
      <View style={styles.pair}>
        <Pressable accessibilityRole="button" onPress={onResume} style={({ pressed }) => [styles.choice, { backgroundColor: tint.tone, opacity: pressed ? 0.8 : 1 }]}>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={tint.onTone} style={styles.choiceName}>
            Keep walking
          </T>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSaving, busy: isSaving }}
          disabled={isSaving}
          onPress={onFinish}
          style={({ pressed }) => [styles.choice, { backgroundColor: quiet.fill, opacity: pressed || isSaving ? 0.6 : 1 }]}
        >
          <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={quiet.ink} style={styles.choiceName}>
            {isSaving ? 'Saving…' : 'Finish'}
          </T>
        </Pressable>
      </View>
      {walk.closedBy === 'phone' ? (
        <Pressable accessibilityRole="button" onPress={onAllow} style={({ pressed }) => [styles.allow, { opacity: pressed ? 0.6 : 1 }]}>
          <T maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.allowName}>
            Allow in background, so it stays open
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  start: { height: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, marginHorizontal: SPACE.lg, marginTop: SPACE.sm, borderRadius: RADIUS.sheet },
  startName: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  live: { minHeight: 80, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginHorizontal: SPACE.lg, marginTop: SPACE.sm, paddingLeft: SPACE.xl, paddingRight: SPACE.md, paddingVertical: SPACE.md, borderRadius: RADIUS.sheet },
  small: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  liveFigures: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.22 },
  kept: { marginHorizontal: SPACE.lg, marginTop: SPACE.sm, paddingTop: SPACE.lg, paddingHorizontal: SPACE.xl, paddingBottom: SPACE.md, borderRadius: RADIUS.sheet },
  keptTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  keptText: { fontSize: 15, lineHeight: 21 },
  pair: { flexDirection: 'row', gap: 6, marginTop: SPACE.md },
  choice: { flex: 1, minHeight: 56, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.add, alignItems: 'center', justifyContent: 'center' },
  choiceName: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  allow: { minHeight: 48, marginTop: 2, justifyContent: 'center' },
  allowName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});
