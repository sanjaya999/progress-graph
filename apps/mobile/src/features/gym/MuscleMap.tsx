/**
 * The body, lit by the sets each muscle got. A finger turns it around, and a tap on a muscle comes
 * closer and lists what trained it. Turning and zooming are transforms on the native driver; the
 * drawing itself changes only with the sets.
 */
import { X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { useCardWidth } from '../../components/graph/GraphCard';
import { SlideChoice } from '../../components/SlideChoice';
import { TextTabs } from '../../components/TextTabs';
import { T } from '../../components/ui';
import type { ServerWorkout } from '../../lib/api';
import { BODIES, BODY_HEIGHT, BODY_WIDTH } from '../../lib/body';
import type { BodySide, Muscle } from '../../lib/body';
import { setBody, useBody } from '../../lib/bodyChoice';
import { muscleAt } from '../../lib/bodyTouch';
import { shortDate } from '../../lib/format';
import { dayWord } from '../../lib/gymView';
import { haptics } from '../../lib/haptics';
import { glide } from '../../lib/motion';
import { HEAT, MUSCLE_NAME, PLENTY, heatOf, rankedMuscles, setCount, setsPerMuscle } from '../../lib/muscles';
import { useTheme, useTint } from '../../lib/theme';
import { mix } from '../../lib/tint';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { BodyFigure, bodyHeight } from './BodyFigure';
import { Tile, Tiles } from './Tiles';

const SPANS = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;
const DAYS = { week: 7, month: 30 } as const;
const SIDES = [
  { value: 'front', label: 'Front' },
  { value: 'back', label: 'Back' },
] as const;

const HEIGHT = 560;
const TOP = 64;
/** The body's width, and how much closer a muscle comes. */
const WIDTH = 240;
const ZOOM = 1.55;
/** It is drawn at its largest, so it stays sharp up close, and stands back at rest. */
const DRAWN = WIDTH * ZOOM;
const AWAY = 1 / ZOOM;
/** Where a muscle that is looked at stands, from the top of the body's box, and how much of its foot may be free. */
const EYE = 205;
const FOOT = 40;
/** A finger's way for half a turn, and the part of it that is enough. */
const TURN = 230;
const ENOUGH = 0.22;
const DRAG_SLOP = 6;
const TAP_SLOP = 10;
const SPOT = 36;

/** How far the body's middle moves so that a muscle stands at eye height. */
function shiftTo(y: number): number {
  const tall = bodyHeight(WIDTH);
  const top = Math.min(0, Math.max(tall - tall * ZOOM + FOOT, EYE - (y * tall * ZOOM) / BODY_HEIGHT));
  return top + (tall * (ZOOM - 1)) / 2;
}

export const MuscleMap = memo(function MuscleMap({ workouts, today }: { workouts: readonly ServerWorkout[] | undefined; today: string }) {
  const { colors } = useTheme();
  const tint = useTint();
  const width = useCardWidth();
  const bodyName = useBody();
  const body = BODIES[bodyName];
  const [span, setSpan] = useState<'week' | 'month'>('week');
  const [side, setSide] = useState<BodySide>('front');
  const [picked, setPicked] = useState<Muscle | null>(null);

  const sets = useMemo(() => setsPerMuscle(workouts ?? [], today, DAYS[span]), [workouts, today, span]);
  const held = useMemo(() => HEAT.map((share) => mix(tint.stage, tint.tone, share)), [tint]);
  const fills = useMemo(() => new Map([...sets].map(([muscle, { sets: count }]) => [muscle, held[heatOf(count, PLENTY[span])]])), [sets, held, span]);
  const look = { skin: mix(tint.stage, tint.tone, 0.09), limb: mix(tint.stage, tint.tone, 0.16), rest: held[0], fills, picked, line: colors.ink };
  const chip = mix(tint.stage, tint.tone, 0.14);

  const part = picked ? body[side].parts.find((one) => one.muscle === picked) : undefined;
  const shift = part ? shiftTo(part.y) : 0;
  const scale = part ? 1 : AWAY;
  const [turn] = useState(() => new Animated.Value(0));
  const [move] = useState(() => new Animated.Value(0));
  const [near] = useState(() => new Animated.Value(AWAY));
  useEffect(() => {
    const stops = [glide(move, shift), glide(near, scale)];
    return () => stops.forEach((stop) => stop());
  }, [move, near, shift, scale]);

  const choose = useCallback(
    (muscle: Muscle | null) => {
      haptics.select();
      // A second tap lets go.
      const next = muscle === picked ? null : muscle;
      if (next && !body[side].parts.some((one) => one.muscle === next)) setSide(side === 'front' ? 'back' : 'front');
      setPicked(next);
    },
    [picked, body, side],
  );

  const tall = bodyHeight(WIDTH);
  const middle = { x: width / 2, y: TOP + tall / 2 + shift };
  /** From the drawing to the card and back, as it stands now. */
  const unit = (WIDTH / BODY_WIDTH) * ZOOM * scale;
  const place = ([x, y]: readonly [number, number]) => ({ x: middle.x + (x - BODY_WIDTH / 2) * unit, y: middle.y + (y - BODY_HEIGHT / 2) * unit });

  const latest = useRef({ side, picked });
  latest.current = { side, picked };
  const pan = useMemo(() => {
    let from = 0;
    let to = 0;
    const settle = () => {
      const next = Math.abs(to - from) > ENOUGH ? 1 - from : from;
      // Also back to where it was, when the finger did not take it far enough.
      glide(turn, next);
      if (next !== from) haptics.select();
      setSide(next ? 'back' : 'front');
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy) * 1.2,
      onPanResponderGrant: () => {
        from = latest.current.side === 'back' ? 1 : 0;
        to = from;
        if (latest.current.picked) setPicked(null);
      },
      // Either way it turns to its other side.
      onPanResponderMove: (_, { dx }) => {
        to = Math.max(0, Math.min(1, from + (Math.abs(dx) / TURN) * (from ? -1 : 1)));
        turn.setValue(to);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    });
  }, [turn]);

  // A tap never becomes a drag, so it is read from the touches themselves.
  const touch = useRef<{ pageX: number; pageY: number } | null>(null);
  const onTouchStart = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    touch.current = { pageX, pageY };
  };
  const onTouchEnd = ({ nativeEvent: { pageX, pageY, locationX, locationY } }: GestureResponderEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start || Math.abs(pageX - start.pageX) > TAP_SLOP || Math.abs(pageY - start.pageY) > TAP_SLOP) return;
    const found = muscleAt(body[side], (locationX - middle.x) / unit + BODY_WIDTH / 2, (locationY - middle.y) / unit + BODY_HEIGHT / 2);
    if (found) choose(found);
    else if (picked) choose(null);
  };

  const faces = useMemo(() => {
    const face = (angles: string[], seen: [number[], number[]]) => ({
      opacity: turn.interpolate({ inputRange: seen[0], outputRange: seen[1], extrapolate: 'clamp' }),
      transform: [{ perspective: 2200 }, { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: angles }) }],
    });
    return { front: face(['0deg', '84deg'], [[0.5, 0.66], [1, 0]]), back: face(['-84deg', '0deg'], [[0.34, 0.5], [0, 1]]) };
  }, [turn]);

  const ranked = useMemo(() => rankedMuscles(sets), [sets]);
  const count = (muscle: Muscle) => sets.get(muscle)?.sets ?? 0;
  const mine = picked ? sets.get(picked) : undefined;

  return (
    <>
      <View style={styles.heading}>
        <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.title}>
          Muscles
        </T>
        <TextTabs fill label="Muscles over" width={144} options={SPANS} value={span} onChange={setSpan} />
      </View>
      <View style={[styles.card, { backgroundColor: tint.stage }]}>
        <View accessibilityLabel="Body, drag to turn" style={StyleSheet.absoluteFill} {...pan.panHandlers} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
            <Animated.View
              style={[
                styles.body,
                { left: width / 2 - DRAWN / 2, top: TOP + tall / 2 - bodyHeight(DRAWN) / 2, transform: [{ translateY: move }, { scale: near }] },
              ]}
            >
              {SIDES.map(({ value }) => (
                // As a texture, so that turning and zooming draw nothing again and stay smooth at every size.
                <Animated.View key={value} renderToHardwareTextureAndroid style={[StyleSheet.absoluteFill, faces[value]]}>
                  <BodyFigure view={body[value]} width={DRAWN} {...look} />
                </Animated.View>
              ))}
            </Animated.View>
          </View>
        </View>
        {/* One place per muscle for a screen reader; a finger goes through to the body. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {body[side].parts.map(({ muscle, spot }) => {
            const { x, y } = place(spot);
            return (
              <View
                key={muscle}
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${MUSCLE_NAME[muscle]}, ${setCount(count(muscle))}`}
                accessibilityState={{ selected: muscle === picked }}
                accessibilityActions={[{ name: 'activate' }]}
                onAccessibilityAction={() => choose(muscle)}
                style={[styles.spot, { left: x - SPOT / 2, top: y - SPOT / 2 }]}
              />
            );
          })}
        </View>
        <View style={styles.side}>
          <SlideChoice
            label="Side of the body"
            options={SIDES}
            value={side}
            onChange={(next) => {
              setPicked(null);
              setSide(next);
            }}
            tint={tint}
            track={chip}
            at={turn}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={bodyName === 'man' ? 'Show a woman' : 'Show a man'}
          onPress={() => {
            haptics.select();
            setBody(bodyName === 'man' ? 'woman' : 'man');
          }}
          style={({ pressed }) => [styles.swap, { backgroundColor: chip, opacity: pressed ? 0.6 : 1 }]}
        >
          <Svg width={25} height={25} viewBox="0 0 24 24">
            <Path d="M8.6 7a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0-6.8 0M5 20.5c0-4 3-6.5 7-6.5s7 2.5 7 6.5" fill="none" stroke={tint.tone} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Pressable>
        {picked ? null : (
          <View pointerEvents="none" accessible accessibilityLabel={`From 0 to ${PLENTY[span]} sets and more`} style={styles.scale}>
            <T maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.scaleWord}>
              0
            </T>
            {held.map((fill, step) => (
              <Badge key={HEAT[step]} shape="clover" size={24} fill={fill} ink={fill} />
            ))}
            <T maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.scaleWord}>
              {`${PLENTY[span]}+ sets`}
            </T>
          </View>
        )}
      </View>
      {picked ? (
        <Chosen
          name={MUSCLE_NAME[picked]}
          sub={mine ? `${setCount(mine.sets)}, last trained ${dayWord(mine.last, today, shortDate)}` : `Not trained this ${span}`}
          work={mine?.work ?? []}
          onClose={() => choose(null)}
        />
      ) : sets.size === 0 ? (
        <Tiles>
          <Tile large name="Most trained" value={workouts ? 'Nothing yet' : 'Loading…'} sub={`0 sets this ${span}`} color={tint.tone} />
        </Tiles>
      ) : (
        <Tiles>
          <Tile large name="Most trained" value={MUSCLE_NAME[ranked[0]]} sub={setCount(count(ranked[0]))} color={tint.tone} onPress={() => choose(ranked[0])} />
          <Tile large name="Left behind" value={MUSCLE_NAME[ranked[ranked.length - 1]]} sub={setCount(count(ranked[ranked.length - 1]))} color={tint.tone} onPress={() => choose(ranked[ranked.length - 1])} />
        </Tiles>
      )}
    </>
  );
});

/** The muscle in front: its sets and the exercises they came from. */
function Chosen({ name, sub, work, onClose }: { name: string; sub: string; work: ReadonlyArray<{ exerciseId: string; name: string; sets: number; helps: boolean }>; onClose: () => void }) {
  const { colors, surfaces } = useTheme();
  const tint = useTint();
  return (
    <View style={[styles.chosen, { backgroundColor: surfaces.card }]}>
      <View style={styles.chosenHead}>
        <View style={styles.fill}>
          <T accessibilityRole="header" maxFontSizeMultiplier={1.2} style={styles.chosenName}>
            {name}
          </T>
          <T maxFontSizeMultiplier={1.3} color={tint.tone} style={styles.chosenSub}>
            {sub}
          </T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close muscle" onPress={onClose} style={styles.close}>
          <X size={20} color={colors.ink} />
        </Pressable>
      </View>
      {work.map((one) => (
        <View key={one.exerciseId} accessible accessibilityLabel={`${one.name}, ${setCount(one.sets)}${one.helps ? ', helps' : ''}`} style={styles.work}>
          <T numberOfLines={2} style={styles.workName}>
            {one.name}
          </T>
          {one.helps ? (
            <T color={colors.ink2} style={styles.helps}>
              helps
            </T>
          ) : null}
          <T style={styles.workSets}>{one.sets}</T>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: GUTTER, paddingRight: SPACE.lg, paddingTop: SPACE.xxl, paddingBottom: SPACE.xs },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  card: {
    height: HEIGHT,
    marginHorizontal: SPACE.lg,
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  body: { position: 'absolute', width: DRAWN, height: bodyHeight(DRAWN) },
  spot: { position: 'absolute', width: SPOT, height: SPOT },
  side: { position: 'absolute', left: SPACE.lg, top: SPACE.lg, width: 170 },
  swap: { position: 'absolute', right: SPACE.md, top: 13, width: 48, height: 48, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  scale: { position: 'absolute', left: 0, right: 0, bottom: SPACE.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  scaleWord: { marginHorizontal: SPACE.xs, fontSize: 14, lineHeight: 20 },
  chosen: {
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingTop: SPACE.lg,
    paddingBottom: SPACE.md,
    paddingLeft: GUTTER,
    paddingRight: SPACE.sm,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  chosenHead: { flexDirection: 'row' },
  chosenName: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.3 },
  chosenSub: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  close: { width: 48, height: 48, marginTop: -6, alignItems: 'center', justifyContent: 'center' },
  work: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingRight: SPACE.md },
  workName: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '500' },
  helps: { fontSize: 14, lineHeight: 19 },
  workSets: { minWidth: 32, textAlign: 'right', fontSize: 17, lineHeight: 23, fontWeight: '700' },
});
