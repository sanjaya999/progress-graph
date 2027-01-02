/**
 * The day's water as a body that fills. The water lies behind a drawing in the card's color with the body
 * cut out of it, so its level and its waves are only transforms on the native driver and nothing is drawn
 * again while they move.
 */
import { useFocusEffect } from 'expo-router';
import { Undo2 } from 'lucide-react-native';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import Svg, { Defs, G, Mask, Path, Rect } from 'react-native-svg';

import { Figure, useCardWidth } from '../../components/graph/GraphCard';
import { T } from '../../components/ui';
import { BODIES, BODY_HEIGHT, BODY_WIDTH, outline } from '../../lib/body';
import { useBody } from '../../lib/bodyChoice';
import { formatNumber } from '../../lib/format';
import { glide, motionOff } from '../../lib/motion';
import { numberSize } from '../../lib/nutritionView';
import { useTheme, useTint } from '../../lib/theme';
import { mix, quietOn } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { surfaceAt, tankSizes, waterLabel } from '../../lib/water';
import type { Sight } from './useSight';

const HEIGHT = 372;
const GROWTH = 1.15;

/** In the drawing's own units: the length of two waves, after which they look the same again, and the room they need. */
const DRIFT = 220;
const CREST = 12;
const WAVES = `M0 6${'q27.5 -11 55 0t55 0'.repeat(4)}V${CREST}H0Z`;
/** How far the drawing in front reaches past the body's box, so no water shows at its edges. */
const BLEED = 4;
const FRAME = { x: -BLEED, y: -BLEED, width: BODY_WIDTH + 2 * BLEED, height: BODY_HEIGHT + 2 * BLEED };
/** Milliseconds for one drift: the front waves, and the paler ones behind them the other way. */
const FRONT_MS = 3600;
const BACK_MS = 6500;

export const WaterTank = memo(function WaterTank({
  waterMl,
  targetMl,
  lastMl,
  sight,
  onAdd,
  onUndo,
  onOther,
}: {
  waterMl: number;
  targetMl: number;
  /** The last water of the day, which Undo takes back. */
  lastMl: number | undefined;
  /** Whether the card is on a page that stands still: the waves rest otherwise, so they never cost a scroll its frames. */
  sight: Sight;
  onAdd: (amountMl: number) => void;
  onUndo: () => void;
  onOther: () => void;
}) {
  const { colors } = useTheme();
  const { tone, onTone, stage } = useTint();
  const { body, column } = tankSizes(useCardWidth());
  const missing = Math.round(targetMl - waterMl);
  const chip = mix(stage, tone, 0.16);
  const amount = formatNumber(waterMl);
  return (
    <View style={[styles.card, { backgroundColor: stage }]}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${amount} of ${formatNumber(targetMl)} millilitres of water`}
        style={[styles.body, { top: (HEIGHT - (body * BODY_HEIGHT) / BODY_WIDTH) / 2 }]}
      >
        <FillingBody width={body} level={targetMl > 0 ? waterMl / targetMl : 0} sight={sight} tone={tone} stage={stage} />
      </View>
      <View style={[styles.words, { width: column }]}>
        <Figure size={numberSize(amount, column, 48)}>{amount}</Figure>
        <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tone} style={styles.line}>
          {`of ${formatNumber(targetMl)} ml`}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tone} style={styles.line}>
          {missing > 0 ? `${formatNumber(missing)} ml to go` : 'Goal reached'}
        </T>
      </View>
      <View style={[styles.buttons, { width: column }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={lastMl ? `Undo ${waterLabel(lastMl)} of water` : 'Undo water'}
          accessibilityState={{ disabled: !lastMl }}
          disabled={!lastMl}
          onPress={onUndo}
          style={({ pressed }) => [styles.undo, { opacity: !lastMl ? 0.4 : pressed ? 0.6 : 1 }]}
        >
          <Undo2 size={20} color={quietOn(stage, colors)} strokeWidth={2} />
          <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={quietOn(stage, colors)} style={styles.small}>
            {lastMl ? `Undo ${waterLabel(lastMl)}` : 'Undo'}
          </T>
        </Pressable>
        <Amount amountMl={250} label="+250 ml" fill={tone} ink={onTone} style={styles.most} onAdd={onAdd} />
        <View style={styles.pair}>
          <Amount amountMl={100} label="+100" fill={chip} ink={tone} style={styles.less} onAdd={onAdd} />
          <Amount amountMl={500} label="+500" fill={chip} ink={tone} style={styles.more} onAdd={onAdd} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Other amount of water"
          onPress={onOther}
          style={({ pressed }) => [styles.other, { opacity: pressed ? 0.6 : 1 }]}
        >
          <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={tone} style={styles.small}>
            Other amount
          </T>
        </Pressable>
      </View>
    </View>
  );
});

function Amount({ amountMl, label, fill, ink, style, onAdd }: { amountMl: number; label: string; fill: string; ink: string; style: ViewStyle; onAdd: (amountMl: number) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${amountMl} ml of water`}
      onPress={() => onAdd(amountMl)}
      style={({ pressed }) => [styles.amount, { backgroundColor: fill, transform: [{ scale: pressed ? 0.98 : 1 }] }, style]}
    >
      <T numberOfLines={1} maxFontSizeMultiplier={GROWTH} color={ink} style={amountMl === 250 ? styles.mostName : styles.amountName}>
        {label}
      </T>
    </Pressable>
  );
}

const FillingBody = memo(function FillingBody({ width, level, sight, tone, stage }: { width: number; level: number; sight: Sight; tone: `#${string}`; stage: `#${string}` }) {
  const person = outline(BODIES[useBody()].front);
  const unit = width / BODY_WIDTH;
  const height = BODY_HEIGHT * unit;
  const limb = mix(stage, tone, 0.22);
  const surface = surfaceAt(level);
  const [place] = useState(() => new Animated.Value(surface));
  useEffect(() => glide(place, surface), [place, surface]);
  const inSight = useSyncExternalStore(sight.subscribe, sight.get);
  const moving = useAwake() && inSight;
  const front = useDrift(FRONT_MS, moving);
  const back = useDrift(BACK_MS, moving);
  const along = (drift: Animated.Value, from: number, to: number) => ({ transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [from * unit, to * unit] }) }] });
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: limb }}>
      <Animated.View
        style={[styles.water, { transform: [{ translateY: place.interpolate({ inputRange: [0, BODY_HEIGHT], outputRange: [-(CREST / 2) * unit, height - (CREST / 2) * unit] }) }] }]}
      >
        <Animated.View style={along(back, -DRIFT, 0)}>
          <Waves unit={unit} color={mix(limb, tone, 0.45)} />
        </Animated.View>
        <Animated.View style={[styles.front, along(front, 0, -DRIFT)]}>
          <Waves unit={unit} color={tone} />
        </Animated.View>
        {/* One over the waves' foot, so no seam shows between them. */}
        <View style={{ width, height, marginTop: -1, backgroundColor: tone }} />
      </Animated.View>
      <Cutout person={person} unit={unit} skin={mix(stage, tone, 0.1)} stage={stage} />
    </View>
  );
});

const Waves = memo(function Waves({ unit, color }: { unit: number; color: string }) {
  return (
    <Svg width={2 * DRIFT * unit} height={CREST * unit} viewBox={`0 0 ${2 * DRIFT} ${CREST}`}>
      <Path d={WAVES} fill={color} />
    </Svg>
  );
});

/** Everything but the body, in the card's color, with a soft edge around it. Drawn once. */
const Cutout = memo(function Cutout({ person, unit, skin, stage }: { person: string; unit: number; skin: string; stage: string }) {
  return (
    <Svg
      width={FRAME.width * unit}
      height={FRAME.height * unit}
      viewBox={`${FRAME.x} ${FRAME.y} ${FRAME.width} ${FRAME.height}`}
      style={[styles.cutout, { left: -BLEED * unit, top: -BLEED * unit }]}
    >
      <Defs>
        <Mask id="aroundBody" maskUnits="userSpaceOnUse" {...FRAME}>
          <Rect {...FRAME} fill="#FFFFFF" />
          <Path d={person} fill="#000000" />
        </Mask>
      </Defs>
      <G mask="url(#aroundBody)">
        <Rect {...FRAME} fill={stage} />
        <Path d={person} fill={skin} stroke={skin} strokeWidth={7} strokeLinejoin="round" />
      </G>
    </Svg>
  );
});

/** This tab is the one on screen and the app is in front. */
function useAwake(): boolean {
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const [front, setFront] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setFront(state === 'active'));
    return () => subscription.remove();
  }, []);
  return focused && front;
}

/** Runs from 0 to 1 again and again while `moving`, on the native driver. Otherwise, and with the phone's animations off, it rests where it is and later goes on from there. */
function useDrift(duration: number, moving: boolean): Animated.Value {
  const [drift] = useState(() => new Animated.Value(0));
  const rested = useRef(0);
  useEffect(() => {
    if (!moving || motionOff()) return;
    let stopped = false;
    const from = rested.current;
    // A steady speed, which no spring has. At 60 steps a second it moves about 1 dp a step.
    const run = (part: number) =>
      // eslint-disable-next-line no-restricted-properties
      Animated.timing(drift, { toValue: 1, duration: duration * part, easing: Easing.linear, useNativeDriver: true });
    drift.setValue(from);
    run(1 - from).start(({ finished }) => {
      if (!finished || stopped) return;
      drift.setValue(0);
      Animated.loop(run(1)).start();
    });
    return () => {
      stopped = true;
      drift.stopAnimation((place) => {
        rested.current = place % 1;
      });
    };
  }, [drift, duration, moving]);
  return drift;
}

const styles = StyleSheet.create({
  card: { height: HEIGHT, marginHorizontal: SPACE.lg, borderRadius: RADIUS.ribbon, overflow: 'hidden' },
  body: { position: 'absolute', left: 6 },
  water: { position: 'absolute', left: 0, top: 0 },
  front: { position: 'absolute', left: 0, top: 0 },
  cutout: { position: 'absolute' },
  words: { position: 'absolute', right: SPACE.lg, top: 22 },
  line: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  buttons: { position: 'absolute', right: SPACE.lg, bottom: SPACE.lg, gap: SPACE.xs },
  undo: { height: 48, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.xs },
  small: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  amount: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.sm },
  most: { height: 72, borderTopLeftRadius: RADIUS.sheet, borderTopRightRadius: RADIUS.sheet },
  mostName: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: SPACE.xs },
  less: { flex: 1, height: 56, borderBottomLeftRadius: RADIUS.group },
  more: { flex: 1, height: 56, borderBottomRightRadius: RADIUS.group },
  amountName: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  other: { height: 48, alignItems: 'center', justifyContent: 'center' },
});
