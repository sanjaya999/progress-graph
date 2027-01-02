/** The card at the foot, whose contents turn with the pages, and Next beside it. */
import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Badge, Rising } from '../../components/Badge';
import type { Muscle } from '../../lib/body';
import { SHAPES, SHAPE_BOX } from '../../lib/shapes';
import { RADIUS } from '../../lib/tokens';
import type { PageId } from '../../lib/welcome/record';
import { HABIT, LIFTS, MEALS, SETS, WALK_FACTS, dayWords } from '../../lib/welcome/scenes';
import type { Day } from '../../lib/welcome/scenes';
import { useSwitch } from './over';
import { Moving, Say, Stroke, follow, useLoop, useScene } from './parts';

const GAP = 8;
/** Phones on which a card has little room beside its buttons. */
const NARROW = 350;
const SIDE = 16;

/** On a narrow phone and with large text the name on a card gets smaller before it is cut, and the words under it take a second line. */
const LEAST = 0.72;

function Two({ title, note, color, size = 17, lines = 1 }: { title: string; note: string; color?: string; size?: number; lines?: number }) {
  const { look, frame } = useScene();
  const { cardText } = frame;
  return (
    <View style={styles.two}>
      <Say numberOfLines={lines} adjustsFontSizeToFit={lines === 1} minimumFontScale={LEAST} style={{ fontSize: size * cardText, lineHeight: Math.max(18, size * 1.3) * cardText, fontWeight: '700' }}>{title}</Say>
      <Say numberOfLines={(frame.width < NARROW || frame.scale > 1.15) && lines === 1 ? 2 : 1} color={color ?? look.quiet} style={{ fontSize: 14 * cardText, lineHeight: 18 * cardText, fontWeight: '500' }}>{note}</Say>
    </View>
  );
}

// ---- Each page's card ----

const NUDGE_MS = 1900;

function GoalCard({ isDone, onTick }: { isDone: boolean; onTick: () => void }) {
  const { look, isAwake, front, frame } = useScene();
  const nudge = useLoop(NUDGE_MS, isAwake && front === 'goal' && !isDone);
  const ring = useMemo(() => ({ opacity: follow(nudge, [0, 0, 0.15, 0.9, 0.7, 0, 1, 0]), transform: [{ scale: follow(nudge, [0, 1, 0.7, 1.42, 1, 1.42]) }] }), [nudge]);
  return (
    <View style={[styles.row, frame.width < NARROW && styles.tight]}>
      <Badge shape={isDone ? 'sun' : 'clover'} size={frame.width < NARROW ? 40 : 48} fill={isDone ? look.tone : look.open} ink={isDone ? look.onTone : look.ink} label={isDone ? undefined : '+8'} icon={isDone ? (ink) => <Stroke name="tick" color={ink} size={23} width={3} /> : undefined} />
      <Two title="Read a book" note={isDone ? 'Today' : 'Tap the tick'} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Done: Read a book"
        accessibilityState={{ selected: isDone }}
        hitSlop={6}
        onPress={onTick}
        style={[styles.round, { backgroundColor: isDone ? undefined : look.tone }]}
      >
        {isDone ? null : <Animated.View pointerEvents="none" style={[styles.nudge, { borderColor: look.tone }, ring]} />}
        {isDone ? <Say numberOfLines={1} color={look.tone} style={styles.done}>Done</Say> : <Stroke name="tick" color={look.onTone} width={2.8} />}
      </Pressable>
    </View>
  );
}

function GymCard({ muscle, done, width, onSet }: { muscle: Muscle; done: number; width: number; onSet: (set: number) => void }) {
  const { look, frame } = useScene();
  const lift = LIFTS[muscle] ?? LIFTS.chest!;
  const isNarrow = width < 260;
  const badge = isNarrow ? 36 : 42;
  // The name gets what the three sets leave, in smaller type if need be and then on two lines.
  const room = width - 26 - 3 * (badge + 4);
  const size = Math.min(17, room / lift.name.length / 0.545 / frame.cardText);
  return (
    <View style={[styles.row, { gap: 6 }]}>
      <Two title={lift.name} note={lift.load} size={Math.max(14, size)} lines={size < 14 ? 2 : 1} />
      <View style={styles.sets}>
        {SETS.map((set) => {
          const isDone = done >= set;
          return (
            <Pressable
              key={set}
              accessibilityRole="button"
              accessibilityLabel={`Set ${set}${isDone ? ', done' : ''}`}
              accessibilityState={{ selected: isDone }}
              hitSlop={{ top: 8, bottom: 8 }}
              onPress={() => onSet(set)}
              style={[styles.set, { width: badge + 4 }]}
            >
              <Badge shape={isDone ? 'sun' : 'clover'} size={badge} type={16} fill={isDone ? look.tone : look.open} ink={isDone ? look.onTone : look.ink} label={isDone ? undefined : String(set)} icon={isDone ? (ink) => <Stroke name="tick" color={ink} size={20} width={3} /> : undefined} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const PLATE = 50;
function Plate({ color }: { color: string }) {
  return (
    <Svg width={PLATE} height={PLATE} viewBox={SHAPE_BOX}>
      <Path d={SHAPES.clover} fill={color} />
    </Svg>
  );
}

function FoodCard({ meal, onEat }: { meal: number; onEat: () => void }) {
  const { look, frame } = useScene();
  const { left, level, next } = MEALS[meal];
  const isLast = meal === MEALS.length - 1;
  return (
    <View style={[styles.row, frame.width < NARROW && styles.tight]}>
      <View style={styles.plate}>
        <Plate color={look.food.soft} />
        <Rising height={PLATE} level={level}><Plate color={look.food.tone} /></Rising>
      </View>
      <Two title={left} note={next} color={look.food.tone} />
      <Pressable accessibilityRole="button" accessibilityLabel={isLast ? 'Start again' : `Eat ${next} kcal again`} hitSlop={6} onPress={onEat} style={[styles.round, { backgroundColor: look.food.tone }]}>
        <Stroke name="plus" color={look.food.onTone} width={2.6} />
      </Pressable>
    </View>
  );
}

function WalkCard() {
  const { look, frame } = useScene();
  const { cardText } = frame;
  return (
    <View style={[styles.row, styles.facts]}>
      {WALK_FACTS.map(([value, name]) => (
        <View key={name} accessible accessibilityLabel={`${value} ${name}`}>
          <Say numberOfLines={1} style={{ fontSize: 20 * cardText, lineHeight: 25 * cardText, fontWeight: '700' }}>{value}</Say>
          <Say numberOfLines={1} color={look.quiet} style={{ fontSize: 14 * cardText, lineHeight: 18 * cardText, fontWeight: '500' }}>{name}</Say>
        </View>
      ))}
    </View>
  );
}

const WEEK = HABIT.map((value, day) => `M${day * 13.6} 40V${(43 - value * 40).toFixed(0)}q0 -3 3 -3h4q3 0 3 3V40Z`);
const BEST_DAY = HABIT.indexOf(Math.max(...HABIT) as (typeof HABIT)[number]);

function DaysCard({ day }: { day: Day | null }) {
  const { look, frame } = useScene();
  const week = frame.width < NARROW ? 62 : 92;
  const { title, text } = day ? dayWords(day) : { title: 'Best: Tuesday', text: '91% done' };
  return (
    <View style={[styles.row, styles.wide]}>
      <Two title={title} note={text} />
      <Svg width={week} height={40} viewBox="0 0 92 40" preserveAspectRatio="none">
        <Path d={WEEK.filter((_, index) => index !== BEST_DAY).join('')} fill={look.tone} fillOpacity={0.38} />
        <Path d={WEEK[BEST_DAY]} fill={look.tone} />
      </Svg>
    </View>
  );
}

const TRAVEL = 24;
function SwitchCard({ title, note, label, isOn, onFlip }: { title: string; note: string; label: string; isOn: boolean; onFlip: () => void }) {
  const { look } = useScene();
  const on = useSwitch(isOn);
  const slide = useMemo(() => ({ on: follow(on, [0, 0, 1, 1]), off: follow(on, [0, 1, 1, 0]), x: follow(on, [0, 0, 1, TRAVEL]) }), [on]);
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: isOn }} onPress={onFlip} style={[styles.row, styles.wide]}>
      <Two title={title} note={note} />
      <View style={[styles.track, { backgroundColor: look.open }]}>
        <Animated.View style={[styles.track, styles.layer, { backgroundColor: look.tone, opacity: slide.on }]} />
        <Animated.View style={[styles.knob, { transform: [{ translateX: slide.x }] }]}>
          <Animated.View style={[styles.knob, styles.inKnob, { backgroundColor: look.quiet, opacity: slide.off }]} />
          <Animated.View style={[styles.knob, styles.inKnob, { backgroundColor: look.onTone, opacity: slide.on }]} />
        </Animated.View>
      </View>
    </Pressable>
  );
}

// ---- The card ----

export interface CardState {
  isDone: boolean;
  muscle: Muscle;
  sets: number;
  meal: number;
  day: Day | null;
  isLocked: boolean;
  isVaultOpen: boolean;
  hasInternet: boolean;
}

export interface CardActions {
  onTick: () => void;
  onSet: (set: number) => void;
  onEat: () => void;
  onFlip: () => void;
  onInternet: () => void;
}

export const Foot = memo(function Foot({ isLast, onNext, ...card }: CardState & CardActions & { isLast: boolean; onNext: () => void }) {
  const { frame, story, look, drive, edition, front, isBuilt } = useScene();
  const { pages } = story;
  const width = frame.width - 2 * SIDE - GAP - frame.next;
  const last = pages.length - 1;
  const strip = useMemo(() => follow(drive.s, [0, 0, last, -last * width]), [drive, last, width]);

  const contentOf = (page: PageId): ReactNode => {
    switch (page) {
      case 'goal': return <GoalCard isDone={card.isDone} onTick={card.onTick} />;
      case 'gym': return <GymCard muscle={card.muscle} done={card.sets} width={width} onSet={card.onSet} />;
      case 'food': return <FoodCard meal={card.meal} onEat={card.onEat} />;
      case 'walk': return <WalkCard />;
      case 'days': return <DaysCard day={card.day} />;
      case 'friends': return <SwitchCard title="Our server’s view" note={card.isLocked ? 'Who and when, never what' : 'Tap to see it'} label="See it as our server does" isOn={card.isLocked} onFlip={card.onFlip} />;
      case 'rest': return (
        <View style={[styles.row, styles.wide]}>
          {card.isVaultOpen ? <Two title="Opens with your lock" note="Shuts a minute after you leave" /> : <Two title="Turn on what you want" note={edition.hasAccount ? 'On All, any time' : 'On All and in Profile'} />}
        </View>
      );
      case 'truth': return edition.hasAccount
        ? <SwitchCard title="Internet" note={card.hasInternet ? 'On' : 'Off'} label="Internet" isOn={card.hasInternet} onFlip={card.onInternet} />
        : <View style={[styles.row, styles.wide]}><Two title="Make one any time" note="In Profile. Your data comes along." /></View>;
      case 'start': return null;
    }
  };

  const isAway = front === 'start';
  return (
    <Moving by={drive.intro} pointerEvents={isAway ? 'none' : 'box-none'} importantForAccessibility={isAway ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={isAway} style={[styles.foot, { bottom: frame.foot, height: frame.card }]} moves={{ opacity: [0.1, 0, 0.4, 1] }}>
      <Leaving>
        <View style={[styles.card, { width, backgroundColor: look.slot }]}>
          <Moving page="food" style={[StyleSheet.absoluteFill, { backgroundColor: look.food.stage }]} moves={{ opacity: [-1, 0, 0, 1, 1, 0] }} />
          {pages.includes('walk') ? <Moving page="walk" style={[StyleSheet.absoluteFill, { backgroundColor: look.tile }]} moves={{ opacity: [-1, 0, 0, 1, 1, 0] }} /> : null}
          <Animated.View style={[styles.strip, { width: pages.length * width, transform: [{ translateX: strip }] }]}>
            {pages.map((page, at) => (
              <View
                key={page}
                pointerEvents={front === page ? 'auto' : 'none'}
                importantForAccessibility={front === page ? 'auto' : 'no-hide-descendants'}
                accessibilityElementsHidden={front !== page}
                style={[styles.page, { left: at * width, width }]}
              >
                {isBuilt(page) ? contentOf(page) : null}
              </View>
            ))}
          </Animated.View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isLast ? 'Done' : 'Next'}
          onPress={onNext}
          style={({ pressed }) => [styles.next, { width: frame.next, backgroundColor: look.tone, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
        >
          <Stroke name={isLast ? 'tick' : 'next'} color={look.onTone} size={29} width={isLast ? 2.8 : 2.6} />
        </Pressable>
      </Leaving>
    </Moving>
  );
});

/** Sinks away as the goals of the last page come. */
function Leaving({ children }: { children: ReactNode }) {
  const { story, frame } = useScene();
  if (!story.pages.includes('start')) return <View style={styles.both}>{children}</View>;
  const { k } = frame;
  return <Moving page="start" style={styles.both} moves={{ opacity: [-0.92, 1, -0.62, 0], y: [-1, 0, -0.5, 96 / k] }}>{children}</Moving>;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  foot: { position: 'absolute', left: SIDE, right: SIDE },
  both: { flex: 1, flexDirection: 'row', gap: GAP },
  card: { borderRadius: RADIUS.sheet, overflow: 'hidden' },
  strip: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  page: { position: 'absolute', top: 0, bottom: 0 },
  next: { borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 12 },
  tight: { gap: 7, paddingLeft: 10, paddingRight: 8 },
  wide: { paddingLeft: 18, paddingRight: 14 },
  facts: { justifyContent: 'space-between', paddingLeft: 22, paddingRight: 22 },
  two: { flex: 1, minWidth: 0 },
  round: { width: 50, height: 50, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  nudge: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: RADIUS.pill, borderWidth: 2 },
  done: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  sets: { flexDirection: 'row' },
  set: { height: 52, alignItems: 'center', justifyContent: 'center' },
  plate: { width: PLATE, height: PLATE },
  track: { width: 56, height: 32, borderRadius: RADIUS.pill },
  knob: { position: 'absolute', left: 4, top: 4, width: 24, height: 24, borderRadius: RADIUS.pill },
  inKnob: { left: 0, top: 0 },
});
