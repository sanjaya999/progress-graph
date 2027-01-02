/**
 * The line itself. Every page has its own piece of it, which never changes, and a window that ends at the dot
 * shows as much as has been drawn: the window moves with the dot, and what is in it moves back by as much.
 */
import { memo, useMemo } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Motion } from '../../components/SlidingPill';
import { RADIUS } from '../../lib/tokens';
import { TODAY, YESTERDAY, heightOf, originOf, samplesOf } from '../../lib/welcome/line';
import type { Box, Tile } from '../../lib/welcome/line';
import { RIVAL } from '../../lib/welcome/scenes';
import { follow, turning, useLoop, useScene } from './parts';

/** How far the water reaches on the board, from empty to full. */
const DEPTH = 470;
/** The water of the first visit: two fifths. */
export const FIRST_LEVEL = 0.4;

/** How far the water has risen since the page opened, in dp. Only near its page, as the line lies on it. */
export function useLift(): Motion {
  const { drive, story, frame } = useScene();
  const { k } = frame;
  const at = story.pages.indexOf('food');
  return useMemo(
    () => Animated.multiply<number>(follow(drive.level, [0, FIRST_LEVEL * DEPTH * k, 1, (FIRST_LEVEL - 1) * DEPTH * k]), follow(drive.s, [-0.7, 0, 0, 1, 0.7, 0], at)),
    [drive, at, k],
  );
}

/** How open today still is on the first page: 1 before the tick, 0 after it, and 0 as soon as the page is left. */
export function useOpenness(): Motion {
  const { drive } = useScene();
  return useMemo(() => Animated.multiply<number>(follow(drive.tick, [0, 1, 1, 0]), follow(drive.s, [0, 1, 0.1, 0])), [drive]);
}

/** A picture of a part of the board. Its sides may be rounded to whole pixels apart from each other, so it fills them as they are. */
const scaled = (box: Box, k: number) => ({ width: box.width * k, height: box.height * k, viewBox: `${box.x} ${box.y} ${box.width} ${box.height}`, preserveAspectRatio: 'none' });
export { scaled as pictureOf };

/** Where the line ends on the phone. */
function useEnd() {
  const { drive, story, frame } = useScene();
  return useMemo(() => {
    const { k } = frame;
    const begin = story.line[0][0] * k;
    const drawn = follow(drive.intro, [0.3, 0, 0.98, 1]);
    const target = follow(drive.s, story.spots.flatMap((spot, at) => [at, spot * k - begin]));
    /** Along the world, and from there across the phone. */
    const world = Animated.add<number>(Animated.multiply<number>(target, drawn), new Animated.Value(begin));
    return { world, edge: Animated.subtract<number>(world, drive.place) };
  }, [drive, story, frame]);
}

export const LineLayer = memo(function LineLayer() {
  const { drive, story, look, frame, isBuilt } = useScene();
  const { k, art, width, height } = frame;
  const lift = useLift();
  const openness = useOpenness();
  const { world, edge } = useEnd();
  const truth = story.pages.indexOf('truth');
  const hasStart = story.pages.includes('start');

  const motion = useMemo(() => {
    const origin = originOf(0, frame);
    const [yesterday, today] = [origin + YESTERDAY[0], origin + TODAY.x].map((x) => x * k);
    const tickedToOpen = (heightOf(TODAY.open) - heightOf(TODAY.done)) * k;
    const onLine = world.interpolate({ ...samplesOf(story.line, k), extrapolate: 'clamp' });
    const late = world.interpolate({ inputRange: [yesterday, today], outputRange: [0, tickedToOpen], extrapolate: 'clamp' });
    const shown = follow(drive.intro, [0.3, 0, 0.31, 1]);
    return {
      back: Animated.multiply<number>(world, new Animated.Value(-1)),
      y: Animated.add<number>(Animated.add<number>(onLine, Animated.multiply<number>(openness, late)), lift),
      shown,
      // On the last page the line is a promise, and the one that was told is over.
      line: hasStart ? Animated.multiply<number>(shown, follow(drive.s, [0, 1, 0.45, 0], truth)) : shown,
    };
  }, [drive, story, frame, k, world, openness, lift, hasStart, truth]);

  const reach = width + 60;
  return (
    <View pointerEvents="none" style={styles.layer}>
      <Animated.View style={{ transform: [{ translateY: lift }] }}>
        <Animated.View style={[styles.window, { left: -reach, width: reach, height, opacity: motion.line, transform: [{ translateX: edge }] }]}>
          <Animated.View style={[styles.layer, { left: reach, top: art, transform: [{ translateX: motion.back }] }]}>
            {story.pages.map((page, at) => (isBuilt(page) ? <Piece key={page} tile={story.tiles[at]} left={at * width} /> : null))}
            {isBuilt('goal') ? <TodayStretch openness={openness} /> : null}
            {isBuilt('friends') ? (
              <Svg {...scaled({ x: 0, y: 140, width: 330, height: 140 }, k)} fill="none" style={[styles.layer, { left: originOf(story.pages.indexOf('friends'), frame) * k, top: 140 * k }]}>
                <Path d={RIVAL} stroke={look.quiet} strokeOpacity={0.6} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            ) : null}
          </Animated.View>
        </Animated.View>
      </Animated.View>
      <Animated.View style={[styles.layer, { top: art, opacity: motion.shown, transform: [{ translateX: edge }, { translateY: motion.y }] }]}>
        <Dot />
      </Animated.View>
    </View>
  );
});

const Piece = memo(function Piece({ tile, left }: { tile: Tile; left: number }) {
  const { look, frame, drive } = useScene();
  const { k } = frame;
  const picture = scaled(tile.box, k);
  const round = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const later = useMemo(() => follow(drive.s, [0.01, 0, 0.03, 1]), [drive]);
  return (
    <View style={[styles.layer, { left, top: tile.box.y * k }]}>
      <Svg {...picture}>
        {tile.area ? <Path d={tile.area} fill={look.tone} fillOpacity={0.16} /> : null}
        {tile.route ? <Path d={tile.route} stroke={look.tone} strokeWidth={11} {...round} /> : null}
        {tile.bar ? <Path d={tile.bar} stroke={look.ink} strokeWidth={7} {...round} /> : null}
        {tile.line ? <Path d={tile.line} stroke={look.ink} strokeWidth={3.5} {...round} /> : null}
        {tile.dots ? <Path d={tile.dots} fill={look.ink} stroke={look.stage} strokeWidth={2} /> : null}
      </Svg>
      {tile.later ? (
        <Animated.View style={[styles.layer, { opacity: later }]}>
          <Svg {...picture}>
            <Path d={tile.later} stroke={look.ink} strokeWidth={3.5} {...round} />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
});

/** From yesterday to today, which the tick lifts: a bar that turns and stretches. */
const PARTS = [0, 0.25, 0.5, 0.75, 1];

const TodayStretch = memo(function TodayStretch({ openness }: { openness: Motion }) {
  const { look, frame } = useScene();
  const { k } = frame;
  const thick = 3.5 * k;
  const moving = useMemo(() => {
    const across = (TODAY.x - YESTERDAY[0]) * k;
    const ways = PARTS.map((part) => {
      const up = (heightOf(TODAY.done) + (heightOf(TODAY.open) - heightOf(TODAY.done)) * part - YESTERDAY[1]) * k;
      return { part, angle: (Math.atan2(up, across) * 180) / Math.PI, length: Math.hypot(across, up) };
    });
    const length = Math.max(...ways.map((way) => way.length));
    return {
      length,
      transform: [
        { rotate: turning(openness, ways.flatMap(({ part, angle }) => [part, angle])) },
        { scaleX: follow(openness, ways.flatMap((way) => [way.part, way.length / length])) },
      ],
    };
  }, [openness, k]);
  // Views turn around their middle, so yesterday is the middle and only the right half is drawn.
  return (
    <Animated.View
      style={[styles.layer, { left: (originOf(0, frame) + YESTERDAY[0]) * k - moving.length, top: YESTERDAY[1] * k - thick / 2, width: 2 * moving.length, height: thick, transform: moving.transform }]}
    >
      <View style={[styles.stretch, { left: moving.length, width: moving.length, height: thick, backgroundColor: look.ink }]} />
    </Animated.View>
  );
});

const HALO_MS = 2000;
const slowing = Easing.out(Easing.quad);

/** The end of the line, which breathes. */
const Dot = memo(function Dot() {
  const { look, isAwake } = useScene();
  const beat = useLoop(HALO_MS, isAwake, slowing);
  const halo = useMemo(
    () => (isAwake ? { opacity: follow(beat, [0, 0.55, 1, 0]), transform: [{ scale: follow(beat, [0, 0.35, 1, 1.1]) }] } : { opacity: 0.25 }),
    [beat, isAwake],
  );
  return (
    <>
      <Animated.View style={[styles.halo, { backgroundColor: look.tone }, halo]} />
      <View style={[styles.dot, { backgroundColor: look.ink, borderColor: look.stage }]} />
    </>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  window: { position: 'absolute', top: 0, overflow: 'hidden' },
  stretch: { position: 'absolute', borderRadius: RADIUS.mark },
  halo: { position: 'absolute', left: -26, top: -26, width: 52, height: 52, borderRadius: RADIUS.pill },
  dot: { position: 'absolute', left: -10, top: -10, width: 20, height: 20, borderRadius: RADIUS.pill, borderWidth: 3 },
});
