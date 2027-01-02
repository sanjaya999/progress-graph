/**
 * The body of the gym page and of the water page: it stays while the two pass behind it. The water lies
 * behind a drawing in the stage's color with the body cut out of it, as in `WaterTank`, and its surface is
 * the line, so both rise by the same value.
 */
import { memo, useMemo } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, G, Mask, Path, Rect } from 'react-native-svg';

import { BODIES, BODY_BOX, BODY_HEIGHT, BODY_WIDTH, outline } from '../../lib/body';
import type { Muscle } from '../../lib/body';
import { muscleAt } from '../../lib/bodyTouch';
import { MUSCLE_NAME } from '../../lib/muscles';
import { BOARD } from '../../lib/welcome/line';
import { pictureOf, useLift } from './Line';
import { Moving, follow, useLoop, useScene } from './parts';

const PERSON = BODIES.man.front;
const SHAPE = outline(PERSON);
/** Where the body stands on the board, and how much larger than its own drawing. */
const PLACE = { x: 70, y: 14, width: 251 } as const;
const GROWN = PLACE.width / BODY_WIDTH;
const HEIGHT = BODY_HEIGHT * GROWN;
/** It makes way for the water's words. */
const ASIDE = -62;
/** The paper around it, which hides the water. */
const BLEED = 10.5;
const AROUND = { x: -BLEED, y: -BLEED, width: BODY_WIDTH + 2 * BLEED, height: BODY_HEIGHT + 2 * BLEED };
/** The water waits this far below until its page comes. */
const BELOW = 520;

/** The waves behind, in board units: three of them, and how far they drift before they look the same again. */
const WAVE = { length: 160, height: 34, top: 262, still: 24 } as const;
const WAVES = `M0 ${WAVE.still}${`q40 -19 80 0t80 0`.repeat(3)}V${WAVE.height}H0Z`;
const DRIFT_MS = 5200;

function useWay() {
  const { drive, story, frame } = useScene();
  const { k, width } = frame;
  const at = story.pages.indexOf('gym');
  return useMemo(() => follow(drive.s, [-1, width, 0, 0, 1, ASIDE * k, 2, ASIDE * k - width], at), [drive, at, k, width]);
}

export const BodyBehind = memo(function BodyBehind() {
  const { drive, story, frame, look, isBuilt, front, isAwake } = useScene();
  const { k, art, pad } = frame;
  const way = useWay();
  const lift = useLift();
  const gym = story.pages.indexOf('gym');
  const drift = useLoop(DRIFT_MS, isAwake && front === 'food');
  const motion = useMemo(() => {
    const surface = Animated.add<number>(follow(drive.s, [0, BELOW * k, 1, 0], gym), lift);
    return {
      surface,
      drift: follow(drift, [0, 0, 1, -WAVE.length * k]),
      // The water belongs to the world, so it goes against the body that moves over it.
      still: Animated.multiply<number>(Animated.add<number>(Animated.add<number>(way, drive.place), new Animated.Value((pad + PLACE.x) * k)), new Animated.Value(-1)),
    };
  }, [drive, gym, k, pad, lift, drift, way]);
  if (!isBuilt('gym') && !isBuilt('food')) return null;
  const { water } = story;
  const foot = WAVE.height * k;
  return (
    <Animated.View pointerEvents="none" style={[styles.layer, { left: pad * k, top: art, transform: [{ translateX: way }] }]}>
      <View style={[styles.window, { left: PLACE.x * k, top: PLACE.y * k, width: PLACE.width * k, height: HEIGHT * k, backgroundColor: look.limb }]}>
        {water ? (
          <>
            <Animated.View style={[styles.layer, { top: WAVE.top * k, transform: [{ translateY: motion.surface }, { translateX: motion.drift }] }]}>
              <Svg {...pictureOf({ x: 0, y: 0, width: 3 * WAVE.length, height: WAVE.height }, k)}>
                <Path d={WAVES} fill={look.waterBehind} />
              </Svg>
              <View style={{ marginTop: -1, width: 3 * WAVE.length * k, height: BOARD.height * k - foot, backgroundColor: look.waterBehind }} />
            </Animated.View>
            <Animated.View style={[styles.layer, { top: -PLACE.y * k, transform: [{ translateY: motion.surface }, { translateX: motion.still }] }]}>
              <View style={[styles.layer, { left: water.box.x * k, top: water.box.y * k }]}>
                <Svg {...pictureOf(water.box, k)}>
                  <Path d={water.path} fill={look.water} />
                </Svg>
                {/* One over the strip's foot, so no seam shows between them. */}
                <View style={{ marginTop: -1, width: water.box.width * k, height: BOARD.height * k, backgroundColor: look.water }} />
              </View>
            </Animated.View>
          </>
        ) : null}
      </View>
      <Cutout k={k} stage={look.stage} />
    </Animated.View>
  );
});

/** Everything but the body, in the stage's color. Drawn once. */
const Cutout = memo(function Cutout({ k, stage }: { k: number; stage: string }) {
  const unit = GROWN * k;
  return (
    <View style={[styles.layer, { left: (PLACE.x - BLEED * GROWN) * k, top: (PLACE.y - BLEED * GROWN) * k }]}>
      <Svg {...pictureOf(AROUND, unit)}>
        <Defs>
          <Mask id="aroundWelcome" maskUnits="userSpaceOnUse" {...AROUND}>
            <Rect {...AROUND} fill="#FFFFFF" />
            <Path d={SHAPE} fill="#000000" stroke="#000000" strokeWidth={5} strokeLinejoin="round" />
          </Mask>
        </Defs>
        <G mask="url(#aroundWelcome)">
          <Rect {...AROUND} fill={stage} />
        </G>
      </Svg>
    </View>
  );
});

/** The muscles, and those that are lit. A tap on one trains it. */
export const BodyInFront = memo(function BodyInFront({ lit, picked, onPick }: { lit: ReadonlyMap<Muscle, number>; picked: Muscle | null; onPick: (muscle: Muscle) => void }) {
  const { frame, look, isBuilt, front } = useScene();
  const { k, art, pad } = frame;
  const way = useWay();
  if (!isBuilt('gym') && !isBuilt('food')) return null;
  const unit = GROWN * k;
  const size = { width: BODY_WIDTH * unit, height: BODY_HEIGHT * unit };
  const isHere = front === 'gym';
  const trained = [...lit].sort((a, b) => b[1] - a[1]).map(([muscle]) => MUSCLE_NAME[muscle]);
  return (
    <Animated.View
      pointerEvents={isHere ? 'box-none' : 'none'}
      importantForAccessibility={isHere ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!isHere}
      style={[styles.layer, { left: (pad + PLACE.x) * k, top: art + PLACE.y * k, ...size, transform: [{ translateX: way }] }]}
    >
      <Edges unit={unit} color={look.stage} />
      <Moving page="gym" pointerEvents="none" style={styles.layer} moves={{ opacity: [0, 1, 1, 0.22] }}>
        <Muscles unit={unit} color={look.muscle} edge={look.stage} />
      </Moving>
      <Moving page="gym" pointerEvents="none" style={styles.layer} moves={{ opacity: [-0.55, 0, 0, 1, 0.25, 1, 0.75, 0] }}>
        <Svg {...size} viewBox={BODY_BOX}>
          {PERSON.parts.map(({ muscle, path }) => (
            <Path
              key={muscle}
              d={path}
              fill={look.tone}
              fillOpacity={lit.get(muscle) ?? 0}
              stroke={muscle === picked ? look.ink : undefined}
              strokeWidth={muscle === picked ? 2.4 : 0}
              strokeLinejoin="round"
            />
          ))}
        </Svg>
      </Moving>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`Body, front. ${trained.length ? `Trained: ${trained.join(', ')}` : 'Nothing trained'}`}
        onPress={({ nativeEvent: { locationX, locationY } }) => {
          const muscle = muscleAt(PERSON, locationX / unit, locationY / unit);
          if (muscle) onPick(muscle);
        }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
});

const Edges = memo(function Edges({ unit, color }: { unit: number; color: string }) {
  return (
    <View pointerEvents="none" style={styles.layer}>
      <Svg width={BODY_WIDTH * unit} height={BODY_HEIGHT * unit} viewBox={BODY_BOX}>
        <Path d={SHAPE} fill="none" stroke={color} strokeWidth={1.7} strokeLinejoin="round" />
      </Svg>
    </View>
  );
});

const Muscles = memo(function Muscles({ unit, color, edge }: { unit: number; color: string; edge: string }) {
  return (
    <Svg width={BODY_WIDTH * unit} height={BODY_HEIGHT * unit} viewBox={BODY_BOX}>
      <Path d={PERSON.parts.map(({ path }) => path).join('')} fill={color} fillOpacity={0.75} stroke={edge} strokeWidth={1.7} strokeLinejoin="round" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  window: { position: 'absolute', overflow: 'hidden' },
});
