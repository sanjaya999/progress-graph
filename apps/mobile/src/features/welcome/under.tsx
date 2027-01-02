/** What lies under the line on each page: paper, streets, the days' target, and the ground below it. Drawn once. */
import { memo, useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { RADIUS } from '../../lib/tokens';
import { BOARD, DAY_STEP, TODAY, YESTERDAY, heightOf } from '../../lib/welcome/line';
import { MAP } from '../../lib/welcome/scenes';
import { pictureOf, useOpenness } from './Line';
import { Moving, PageLayer, corners, follow, useBoard, useScene } from './parts';

/** Lines of paper as plain views: a picture this large would cost a phone more than they do. */
const Paper = memo(function Paper({ xs, ys, left, top, width, height, k, color }: { xs: readonly number[]; ys: readonly number[]; left: number; top: number; width: number; height: number; k: number; color: string }) {
  return (
    <>
      {ys.map((y) => <View key={`y${y}`} style={[styles.layer, { left: left * k, top: y * k, width: width * k, height: 1, backgroundColor: color }]} />)}
      {xs.map((x) => <View key={`x${x}`} style={[styles.layer, { left: x * k, top: top * k, width: 1, height: height * k, backgroundColor: color }]} />)}
    </>
  );
});

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);

/** A dashed line from the phone's edge to `to`, at the height of a target. */
function Target({ y, to }: { y: number; to: number }) {
  const { look, frame } = useScene();
  const { k, pad } = frame;
  return (
    <View style={[styles.layer, { top: (y - 2) * k }]}>
      <Svg {...pictureOf({ x: -pad, y: y - 2, width: to + pad, height: 4 }, k)}>
        <Path d={`M${-pad} ${y}H${to}`} stroke={look.tone} strokeOpacity={0.8} strokeWidth={1.25} strokeDasharray="5 5" />
      </Svg>
    </View>
  );
}

const GoalUnder = memo(function GoalUnder() {
  const { look, drive, frame } = useScene();
  const { k, pad } = frame;
  const openness = useOpenness();
  const gained = useMemo(() => follow(openness, [0, 1, 0.6, 0]), [openness]);
  const [top, bottom] = [heightOf(TODAY.done), YESTERDAY[1]];
  return (
    <>
      <Moving by={drive.intro} moves={{ opacity: [0.15, 0, 0.5, 1] }}>
        <Moving page="goal" moves={{ opacity: [0.55, 1, 1, 0] }}>
          <View style={[styles.layer, { left: pad * k }]}>
            <Paper k={k} color={look.grid} xs={range(28, 780, 2 * DAY_STEP)} ys={range(130, 440, 77.5)} left={-pad} top={100} width={780 + pad} height={340} />
          </View>
          <Target y={130} to={318} />
        </Moving>
      </Moving>
      {/* What the tick adds under the line. */}
      <Animated.View style={[styles.layer, { left: (pad + YESTERDAY[0]) * k, top: top * k, opacity: gained }]}>
        <Svg {...pictureOf({ x: YESTERDAY[0], y: top, width: TODAY.x - YESTERDAY[0], height: bottom - top }, k)}>
          <Path d={`M${YESTERDAY[0]} ${bottom}L${TODAY.x} ${heightOf(TODAY.open)}V${top}Z`} fill={look.tone} fillOpacity={0.16} />
        </Svg>
      </Animated.View>
    </>
  );
});

const WalkUnder = memo(function WalkUnder() {
  const { look } = useScene();
  const { k, at } = useBoard();
  const { box } = MAP;
  const round = { fill: 'none', strokeLinecap: 'round' } as const;
  return (
    <Moving page="walk" style={at(box.x, box.y)} moves={{ opacity: [-0.95, 0, -0.25, 1, 0.3, 1, 0.9, 0], turn: [-1, 9, 0, 0, 1, -16], scale: [-1, 1.12, 0, 1, 1, 0.94] }}>
      <Svg {...pictureOf(box, k)}>
        <Path d={MAP.park} fill={look.park} />
        <Path d={MAP.river} stroke={look.river} strokeWidth={30} {...round} />
        <Path d={MAP.lanes} stroke={look.lane} strokeWidth={6} {...round} />
        <Path d={MAP.streets} stroke={look.street} strokeWidth={13} {...round} />
      </Svg>
    </Moving>
  );
});

const DaysUnder = memo(function DaysUnder() {
  const { look, frame } = useScene();
  const { k, pad } = frame;
  // Turned around the middle of the board, so as wide on either side of it.
  const box = { x: -130, width: 650 };
  return (
    <>
      <Moving page="days" style={[styles.layer, { left: (pad + box.x) * k, width: box.width * k, height: BOARD.height * k }]} moves={{ opacity: [-1, 0, -0.35, 1, 1, 1, 1.6, 0], turn: [-1, 9, -0.1, 0] }}>
        <Paper k={k} color={look.grid} xs={range(5, box.width, 32)} ys={range(6, 486, 32)} left={0} top={6} width={box.width} height={480} />
      </Moving>
      <Moving page="days" style={styles.layer} moves={{ opacity: [-0.45, 0, 0, 1, 0.5, 0] }}>
        <Target y={40} to={336} />
        <View style={[styles.layer, { left: (pad + 250) * k, top: 28 * k }]}>
          <Svg {...pictureOf({ x: 250, y: 28, width: 120, height: 80 }, k)}>
            <Path d="M262 94L346 42" stroke={look.tone} strokeWidth={3} strokeDasharray="0.1 8" strokeLinecap="round" />
            <Circle cx={350} cy={40} r={6.5} fill={look.stage} stroke={look.tone} strokeWidth={3} />
          </Svg>
        </View>
      </Moving>
    </>
  );
});

/** The tile on which the line becomes a widget. */
const RestUnder = memo(function RestUnder() {
  const { look } = useScene();
  const { tile, k } = useBoard();
  return <Moving page="rest" style={[tile('both', 4, 133), corners(30 * k, 30 * k, RADIUS.sm * k, RADIUS.sm * k), { backgroundColor: look.tile }]} moves={{ x: [-1, -70, 0, 0, 1, 60] }} />;
});

const TruthUnder = memo(function TruthUnder() {
  const { look, story, frame } = useScene();
  const { k, page, height } = frame;
  const { ground } = story;
  if (!ground) return null;
  const left = (ground.box.x - story.pages.indexOf('truth') * page) * k;
  return (
    <Moving page="truth" style={[styles.layer, { left, top: ground.box.y * k }]} moves={{ opacity: [-0.9, 0, -0.2, 1, 0, 1, 0.32, 0] }}>
      <Svg {...pictureOf(ground.box, k)}>
        <Path d={ground.path} fill={look.ground} />
      </Svg>
      <View style={{ marginTop: -1, width: (ground.box.width + 400) * k, height, backgroundColor: look.ground }} />
    </Moving>
  );
});

export const Under = memo(function Under() {
  const { frame } = useScene();
  return (
    <View pointerEvents="none" style={[styles.layer, { top: frame.art }]}>
      <PageLayer page="goal"><GoalUnder /></PageLayer>
      <PageLayer page="walk"><WalkUnder /></PageLayer>
      <PageLayer page="days"><DaysUnder /></PageLayer>
      <PageLayer page="rest"><RestUnder /></PageLayer>
      <PageLayer page="truth"><TruthUnder /></PageLayer>
    </View>
  );
});

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
});
