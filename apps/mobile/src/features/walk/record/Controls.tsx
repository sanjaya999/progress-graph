/** The large buttons of the recording page: Start before it, Pause and Hold to finish during it. */
import { Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { T, Toggle } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme, useTint } from '../../../lib/theme';
import { quietLook } from '../../../lib/tint';
import { RADIUS, SPACE } from '../../../lib/tokens';

const HOLD_FINISH_MS = 1200;
/** Critically damped, and all but there when the hold is over. */
const SWEEP = { stiffness: 16, damping: 8, mass: 1, useNativeDriver: true } as const;
const BACK = { stiffness: 260, damping: 2 * Math.sqrt(260), mass: 1, useNativeDriver: true } as const;

export function AutoPause({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={styles.auto}>
      <T maxFontSizeMultiplier={1.2} importantForAccessibility="no" style={styles.autoName}>
        Pause when I stand still
      </T>
      <Toggle label="Pause when I stand still" value={value} onChange={onChange} />
    </View>
  );
}

export function StartButtons({ isReady, isStarting, offersNoGps, onStart, small }: { isReady: boolean; isStarting: boolean; offersNoGps: boolean; onStart: (withoutGps: boolean) => void; small: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const quiet = quietLook(colors);
  const off = !isReady || isStarting;
  return (
    <View style={styles.starts}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: off, busy: isStarting }}
        disabled={off}
        onPress={() => onStart(false)}
        style={({ pressed }) => [styles.start, { height: small ? 68 : 80, backgroundColor: off ? quiet.fill : tint.tone, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
      >
        <T maxFontSizeMultiplier={1.2} color={off ? colors.ink2 : tint.onTone} style={styles.startName}>
          Start
        </T>
      </Pressable>
      {offersNoGps ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isStarting }}
          disabled={isStarting}
          onPress={() => onStart(true)}
          style={({ pressed }) => [styles.blind, { backgroundColor: tint.stage, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
        >
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2} color={tint.tone} style={styles.blindName}>
            Start without GPS, no route
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

export function WalkButtons({ isPaused, isFinishing, onPause, onFinish, small }: { isPaused: boolean; isFinishing: boolean; onPause: () => void; onFinish: () => void; small: boolean }) {
  const { colors } = useTheme();
  const tint = useTint();
  const quiet = quietLook(colors);
  const strong = { fill: tint.tone, ink: tint.onTone };
  const height = small ? 64 : 72;
  // What is pressed next is the strong one: go on after a pause, finish while walking.
  const pause = isPaused ? strong : quiet;
  const Icon = isPaused ? Play : Pause;
  return (
    <View style={styles.pair}>
      <Pressable
        accessibilityRole="button"
        onPress={onPause}
        style={({ pressed }) => [styles.button, styles.pause, { height, backgroundColor: pause.fill, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
      >
        <Icon size={22} color={pause.ink} fill={pause.ink} strokeWidth={1.5} />
        <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={pause.ink} style={styles.name}>
          {isPaused ? 'Resume' : 'Pause'}
        </T>
      </Pressable>
      <HoldButton height={height} look={isPaused ? quiet : strong} isBusy={isFinishing} onHeld={onFinish} />
    </View>
  );
}

function HoldButton({ height, look, isBusy, onHeld }: { height: number; look: { fill: string; ink: string }; isBusy: boolean; onHeld: () => void }) {
  const [width, setWidth] = useState(0);
  const [holding, setHolding] = useState(false);
  const sweep = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const start = () => {
    if (isBusy) return;
    haptics.tap();
    setHolding(true);
    Animated.spring(sweep, { toValue: 1, ...SWEEP }).start();
    timer.current = setTimeout(() => {
      timer.current = null;
      onHeld();
    }, HOLD_FINISH_MS);
  };
  const cancel = () => {
    stop();
    setHolding(false);
    Animated.spring(sweep, { toValue: 0, ...BACK }).start();
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Hold to finish walk"
      accessibilityHint="Press and hold for one second to finish and save"
      accessibilityState={{ disabled: isBusy, busy: isBusy }}
      disabled={isBusy}
      onPressIn={start}
      onPressOut={cancel}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={[styles.button, styles.hold, { height, backgroundColor: look.fill }]}
    >
      <Sweep width={width} color={look.ink} at={sweep} />
      <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15} color={look.ink} style={styles.name}>
        {isBusy ? 'Saving…' : holding ? 'Keep holding' : 'Hold to finish'}
      </T>
    </Pressable>
  );
}

const Sweep = ({ width, color, at }: { width: number; color: string; at: Animated.Value }): ReactNode => (
  <Animated.View
    pointerEvents="none"
    style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.24, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [-Math.max(1, width), 0], extrapolate: 'clamp' }) }] }]}
  />
);

const styles = StyleSheet.create({
  auto: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md, paddingLeft: 6, paddingRight: 2 },
  autoName: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  starts: { gap: SPACE.sm },
  start: { borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  startName: { fontSize: 24, lineHeight: 32, fontWeight: '700' },
  blind: { height: 60, paddingHorizontal: SPACE.lg, borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  blindName: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: SPACE.sm },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.sheet, overflow: 'hidden' },
  pause: { flex: 1 },
  hold: { flex: 1.35 },
  name: { flexShrink: 1, fontSize: 19, lineHeight: 26, fontWeight: '700' },
});
