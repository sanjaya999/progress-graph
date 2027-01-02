/** What a tap on All just did, in a line above the bar. Android's own toast would lie over the bar that is being put together. */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';

import { useBarSpace } from '../../components/BottomBar';
import { T } from '../../components/ui';
import { glide } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { listeners } from './say';

const STAYS_MS = 2200;

export function Notice() {
  const { colors } = useTheme();
  const bottom = useBarSpace() + SPACE.sm;
  const [said, setSaid] = useState({ text: '', count: 0 });
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const listen = (text: string) => setSaid(({ count }) => ({ text, count: count + 1 }));
    listeners.add(listen);
    return () => void listeners.delete(listen);
  }, []);
  useEffect(() => {
    if (!said.count) return;
    let stop = glide(shown, 1);
    const timer = setTimeout(() => {
      stop();
      stop = glide(shown, 0);
    }, STAYS_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [said, shown]);

  if (!said.count) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.line, { bottom, backgroundColor: colors.ink, opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}
    >
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3} color={colors.canvas} style={styles.text}>
        {said.text}
      </T>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  line: { position: 'absolute', left: SPACE.lg, right: SPACE.lg, minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: RADIUS.add },
  text: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
});
