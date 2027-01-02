/** What lies over the line on each page, and the things on it to touch. */
import { memo, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MaterialSymbol } from '../../components/MaterialSymbol';
import { formatNumber } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { RADIUS } from '../../lib/tokens';
import { BAR_Y, DAY_STEP, heightOf } from '../../lib/welcome/line';
import type { PageId } from '../../lib/welcome/record';
import { TALK, WATER, WEEKDAYS, WEEKS, dayAt, isToCome, levelOf, truthOf } from '../../lib/welcome/scenes';
import type { Day, Fact } from '../../lib/welcome/scenes';
import { useLift } from './Line';
import { FactIcon, Moving, PageLayer, Say, Stroke, corners, ease, follow, turning, useBoard, useLoop, useScene } from './parts';
import type { Moves } from './parts';

/** 0 or 1 as a value that glides between them. */
export function useSwitch(isOn: boolean, speed = 16): Animated.Value {
  const [value] = useState(() => new Animated.Value(isOn ? 1 : 0));
  useEffect(() => ease(value, isOn ? 1 : 0, speed), [value, isOn, speed]);
  return value;
}

/** Two things in one place, of which `value` shows the first at 0 and the second at 1. */
function Either({ value, first, second }: { value: Animated.Value; first: ReactNode; second: ReactNode }) {
  const [off, on] = useMemo(() => [follow(value, [0, 1, 0.5, 0]), follow(value, [0.5, 0, 1, 1])], [value]);
  return (
    <View>
      <Animated.View style={{ opacity: off }}>{first}</Animated.View>
      <Animated.View style={[styles.layer, { opacity: on }]}>{second}</Animated.View>
    </View>
  );
}

// ---- 1. Tick a goal ----

const DATES = [['Dec 20', 28], ['Dec 26', 28 + 6 * DAY_STEP], ['Today', 308]] as const;

const GoalOver = memo(function GoalOver({ isDone }: { isDone: boolean }) {
  const { look, drive, frame } = useScene();
  const { k, at, type } = useBoard();
  const { boardText } = frame;
  // It ends above the words on the target.
  const size = Math.min(boardText, 1.04 * k);
  const number = { fontSize: 76 * size, lineHeight: 84 * size, fontWeight: '700', letterSpacing: -3.4 * size } as const;
  return (
    <Moving by={drive.intro} pointerEvents="none" style={StyleSheet.absoluteFill} moves={{ opacity: [0.55, 0, 0.85, 1] }}>
      <Moving page="goal" style={[styles.row, { left: 24, gap: 10 }]} moves={{ opacity: [0, 1, 0.8, 0], x: [0, 0, 1, -60] }}>
        <View accessible accessibilityLabel={isDone ? '165, 65 more so far' : '157, 57 more so far'} style={styles.baseline}>
          <Either value={drive.tick} first={<Say numberOfLines={1} style={number}>157</Say>} second={<Say numberOfLines={1} style={number}>165</Say>} />
          <View style={{ marginBottom: 14 * size, marginLeft: 10 }}>
            <Either value={drive.tick} first={<Say numberOfLines={1} color={look.tone} style={type(18, 24)}>+57 so far</Say>} second={<Say numberOfLines={1} color={look.tone} style={type(18, 24)}>+65 so far</Say>} />
          </View>
        </View>
      </Moving>
      <Moving page="goal" style={StyleSheet.absoluteFill} moves={{ opacity: [0, 1, 0.7, 0] }}>
        <Say numberOfLines={1} color={look.tone} style={[styles.note, type(14, 20), { left: 24, top: 130 * k - type(14, 20).lineHeight! - 5 * k }]}>
          {`${isDone ? 35 : 43} more to reach 200`}
        </Say>
        {[200, 150, 100].map((level) => (
          <Say key={level} color={level === 200 ? look.tone : look.quiet} style={[type(13, 18, level === 200 ? '700' : '400'), at(336, heightOf(level) - 9)]}>
            {level}
          </Say>
        ))}
        {DATES.map(([name, x]) => (
          <Say key={name} numberOfLines={1} color={look.quiet} style={[type(13, 18, '400'), at(x - 35, 452, 70), styles.centered]}>
            {name}
          </Say>
        ))}
      </Moving>
    </Moving>
  );
});

// ---- 2. The bar of the gym ----

const PLATES = [{ x: 46, width: 16, height: 104, from: 0.5 }, { x: 33, width: 14, height: 74, from: 0.42 }, { x: 329, width: 16, height: 104, from: 0.3 }, { x: 344, width: 14, height: 74, from: 0.22 }] as const;

const GymOver = memo(function GymOver() {
  const { look } = useScene();
  const { k, at } = useBoard();
  return (
    <View pointerEvents="none" style={styles.layer}>
      {PLATES.map(({ x, width, height, from }) => (
        <Moving key={x} page="gym" style={[at(x, BAR_Y - height / 2, width, height), { borderRadius: 7 * k, borderWidth: 2 * k, borderColor: look.stage, backgroundColor: look.tone }]} moves={{ scaleY: [-from, 0, -from + 0.22, 1] }} />
      ))}
    </View>
  );
});

// ---- 3. Water ----

const FoodOver = memo(function FoodOver({ amount, onDrink }: { amount: number; onDrink: () => void }) {
  const { look } = useScene();
  const { at, type, k } = useBoard();
  const lift = useLift();
  return (
    <>
      <Animated.View pointerEvents="none" style={[at(268, 306), { transform: [{ translateY: lift }] }]}>
        <Moving page="food" moves={{ opacity: [-0.7, 0, 0, 1, 0.6, 0], x: [-1, 60, 0, 0] }}>
          <Say numberOfLines={1} style={[type(38, 42, '700'), styles.tight]}>{formatNumber(amount)}</Say>
          <Say numberOfLines={1} color={look.tone} style={type(15, 20)}>{`of ${formatNumber(WATER.goal)} ml`}</Say>
        </Moving>
      </Animated.View>
      <Moving page="food" style={at(266, 412, 112, 64)} moves={{ opacity: [-0.6, 0, 0, 1, 0.6, 0], x: [-1, 90, 0, 0] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add 250 ml of water"
          hitSlop={4}
          onPress={onDrink}
          style={({ pressed }) => [styles.button, { borderRadius: 24 * k, backgroundColor: look.tone, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
        >
          <Say numberOfLines={1} color={look.onTone} style={type(18, 24, '700')}>+250 ml</Say>
        </Pressable>
      </Moving>
    </>
  );
});

// ---- 4. Walk ----

const WalkOver = memo(function WalkOver() {
  const { look } = useScene();
  const { k, at, type } = useBoard();
  return (
    <Moving page="walk" pointerEvents="none" style={styles.layer} moves={{ opacity: [-0.5, 0, -0.1, 1, 0.5, 0] }}>
      <View style={[at(7, 393, 14, 14), { borderRadius: RADIUS.pill, borderWidth: 4 * k, borderColor: look.ink, backgroundColor: look.stage }]} />
      <View style={[at(192, 323, 28, 28), styles.middle, { borderRadius: RADIUS.pill, borderWidth: 2 * k, borderColor: look.tone, backgroundColor: look.stage }]}>
        <Say style={type(14, 18, '700')}>1</Say>
      </View>
    </Moving>
  );
});

// ---- 5. Days ----

const SQUARE = 32;
const GRID = { x: 35, y: 262 } as const;

const DaysOver = memo(function DaysOver({ day, onDay }: { day: Day | null; onDay: (day: Day) => void }) {
  const { look } = useScene();
  const { at, type, k } = useBoard();
  const square = { width: 28 * k, height: 28 * k, margin: 2 * k, borderRadius: 7 * k };
  return (
    <>
      <Moving page="days" pointerEvents="none" style={[styles.layer, { left: 24, top: 12 * k }]} moves={{ opacity: [-0.4, 0, 0, 1, 0.5, 0] }}>
        <Say numberOfLines={1} color={look.tone} style={type(15, 20)}>85 more to reach 250, around Feb 20</Say>
      </Moving>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel="Ten weeks of days, the greener the better. Tuesdays go best."
        onPress={({ nativeEvent: { locationX, locationY } }) => {
          const tapped = dayAt(locationX / k, locationY / k, SQUARE);
          if (tapped) onDay(tapped);
        }}
        style={at(GRID.x, GRID.y, WEEKS * SQUARE, 7 * SQUARE)}
      >
        {Array.from({ length: WEEKS }, (_, week) => (
          <Moving
            key={week}
            page="days"
            pointerEvents="none"
            style={[styles.layer, { left: week * SQUARE * k }]}
            // From left to right, one after the other.
            moves={{ opacity: [-0.8 + week * 0.055, 0, -0.42 + week * 0.045, 1], y: [-0.8 + week * 0.055, 30, -0.36 + week * 0.04, 0] }}
          >
            {WEEKDAYS.map((name, index) => {
              const isChosen = day?.week === week && day.day === index;
              return <View key={name} style={[square, { backgroundColor: isToCome(week, index) ? undefined : look.levels[levelOf(week, index)] }, isChosen && { borderWidth: 3 * k, borderColor: look.ink }]} />;
            })}
          </Moving>
        ))}
      </Pressable>
    </>
  );
});

// ---- 6. Friends ----

const LOCKED = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

const FriendsOver = memo(function FriendsOver({ isLocked, onFlip }: { isLocked: boolean; onFlip: () => void }) {
  const { look, frame } = useScene();
  const { type, k, x } = useBoard();
  const locked = useSwitch(isLocked);
  const words = type(16, 23);
  const bubble = (index: 0 | 1, top: number, from: number, place: object) => {
    const isMine = index === 1;
    const color = isMine ? look.onTone : look.ink;
    const [big, small] = [24 * k, 8 * k];
    return (
      <Moving page="friends" style={[styles.layer, place, { top: top * k }]} moves={{ opacity: [-0.5, 0, -0.05, 1, 0.6, 0], x: [-1, from, 0, 0, 1, -from / 2], scale: [-0.5, 0.9, 0, 1] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isLocked ? `On our server: ${TALK[index].locked}` : TALK[index].plain}
          accessibilityHint="Shows what our server gets"
          onPress={onFlip}
          style={[styles.bubble, corners(big, big, isMine ? small : big, isMine ? big : small), { minHeight: Math.min(58 * k, 48 * Math.max(k, frame.boardText * 0.95)), paddingHorizontal: 17 * k, backgroundColor: isMine ? look.tone : look.tile }]}
        >
          <Animated.View style={{ opacity: Animated.subtract<number>(new Animated.Value(1), locked) }}>
            <Say numberOfLines={1} color={color} style={words}>{TALK[index].plain}</Say>
          </Animated.View>
          <Animated.View style={[styles.behind, { left: 17 * k, right: 4 * k, opacity: locked }]}>
            <Say numberOfLines={1} ellipsizeMode="clip" color={color} style={[words, { fontFamily: LOCKED }]}>{TALK[index].locked}</Say>
          </Animated.View>
        </Pressable>
      </Moving>
    );
  };
  return (
    <>
      <Moving page="friends" pointerEvents="none" style={[styles.layer, { left: 24, top: 6 * k }]} moves={{ opacity: [-0.5, 0, 0, 1, 0.5, 0], x: [-1, 50, 0, 0, 1, -50] }}>
        <Say numberOfLines={1} accessibilityRole="header" style={type(27, 34, '700')}>You lead by 12</Say>
        <Say numberOfLines={1} color={look.tone} style={type(15, 20)}>this week</Say>
      </Moving>
      <Face name="You" x={313} y={74} from={-0.25} fill={look.tone} ink={look.onTone} />
      <Face name="M" x={308} y={136} from={-0.2} fill={look.face} ink={look.ink} />
      {bubble(0, 298, 60, { left: x(64) })}
      {bubble(1, 360, 120, { left: undefined, right: 16 * k })}
      <Moving page="friends" pointerEvents="none" style={[styles.layer, { left: x(64), top: 424 * k }]} moves={{ opacity: [-0.4, 0, 0, 1, 0.6, 0], x: [-1, 180, 0, 0] }}>
        <View style={[styles.call, { minHeight: 50 * k, borderRadius: 24 * k, paddingLeft: 15 * k, paddingRight: 18 * k, backgroundColor: look.tile }]}>
          <Stroke name="video" color={look.tone} size={22 * k} />
          <Say numberOfLines={1} style={words}>Video call, 4:12</Say>
        </View>
      </Moving>
    </>
  );
});

function Face({ name, x, y, from, fill, ink }: { name: string; x: number; y: number; from: number; fill: string; ink: string }) {
  const { look } = useScene();
  const { at, k } = useBoard();
  return (
    <Moving page="friends" pointerEvents="none" style={[at(x, y, 44, 44), styles.middle, { borderRadius: RADIUS.pill, borderWidth: 3 * k, borderColor: look.stage, backgroundColor: fill }]} moves={{ opacity: [from, 0, 0, 1, 0.4, 0], scale: [from, 0.6, 0, 1] }}>
      <Say numberOfLines={1} color={ink} style={{ fontSize: 16.5 * k, lineHeight: 20 * k, fontWeight: '700' }}>{name}</Say>
    </Moving>
  );
}

// ---- 7. And the rest ----

const BARS = [30, 36, 26, 40, 33, 38].map((height, index) => `M${index * 20.5} 44V${48 - height}q0 -4 4 -4h7q4 0 4 4V44Z`).join('');
const BAR_NOW = 'M123 44V28q0 -4 4 -4h7q4 0 4 4V44Z';
const RING_MS = 3200;
const swinging = Easing.inOut(Easing.ease);

/** A tile that gathers with the others: each comes from a little further off. */
function Tile({ from, place, round, label, isPressed, onPress, children }: { from: number; place: object; round: object; label: string; isPressed?: boolean; onPress?: () => void; children: ReactNode }) {
  const { look } = useScene();
  const moves: Moves = { x: [-1, from, 0, 0, 1, -from], opacity: [-1, 0.2, -0.2, 1] };
  return (
    <Moving page="rest" style={place} moves={moves}>
      <Pressable
        accessible
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={label}
        accessibilityState={isPressed === undefined ? undefined : { selected: isPressed }}
        disabled={!onPress}
        onPress={onPress}
        style={[styles.tile, round, { backgroundColor: look.tile }]}
      >
        {children}
      </Pressable>
    </Moving>
  );
}

function TileName({ icon, children }: { icon: ReactNode; children: string }) {
  const { type, k } = useBoard();
  return (
    <View style={[styles.name, { left: 14 * k, top: 12 * k, gap: 8 * k }]}>
      {icon}
      <Say numberOfLines={1} style={type(16, 22, '700')}>{children}</Say>
    </View>
  );
}

function TileNote({ children }: { children: string }) {
  const { look } = useScene();
  const { type, k } = useBoard();
  return <Say numberOfLines={1} color={look.quiet} style={[type(14, 19), styles.note, { left: 16 * k, right: 8 * k, bottom: 11 * k }]}>{children}</Say>;
}

export interface RestState {
  isVaultOpen: boolean;
  isLogged: boolean;
}

const RestOver = memo(function RestOver({ isVaultOpen, isLogged, onVault, onLog }: RestState & { onVault: () => void; onLog: () => void }) {
  const { look, edition, isAwake, front } = useScene();
  const { tile, type, k } = useBoard();
  const vault = useSwitch(isVaultOpen);
  const ring = useLoop(RING_MS, isAwake && front === 'rest', swinging);
  const swing = useMemo(() => ({ transform: [{ rotate: turning(ring, [0, 0, 0.76, 0, 0.8, 13, 0.86, -11, 0.92, 6, 1, 0]) }] }), [ring]);
  const { isAndroid, hasAccount } = edition;
  const size = 24 * k;
  const [small, large] = [8 * k, 30 * k];
  const even = corners(small, small, small, small);
  const big = type(22, 30, '700');
  const hasAssistant = isAndroid || hasAccount;
  const assistantNote = hasAccount ? 'with your own AI key' : 'on this phone';
  const last = isAndroid ? 'On your home screen' : hasAccount ? 'On your computer too' : 'Works with no internet';
  const addInk = isLogged ? look.ink : look.onTone;
  return (
    <>
      <Tile from={70} place={tile(isAndroid ? 'left' : 'both', 140, 116)} round={even} label={`Vault: IDs, vehicles, contacts. ${isVaultOpen ? 'Open' : 'Locked'}`} isPressed={isVaultOpen} onPress={onVault}>
        <TileName icon={<MaterialSymbol filled name="shieldLock" color={look.tone} size={size} />}>Vault</TileName>
        <View style={[styles.layer, { left: 16 * k, top: 46 * k }]}>
          <Either value={vault} first={<Say numberOfLines={1} style={big}>•••• ••••</Say>} second={<Say numberOfLines={1} style={[big, styles.unwrapped]}>PA 48 2190</Say>} />
        </View>
        <TileNote>IDs, vehicles, contacts</TileNote>
      </Tile>
      {isAndroid ? (
        <Tile from={150} place={tile('right', 140, 116)} round={even} label="Screen time. Pauses apps you pick.">
          <TileName icon={<MaterialSymbol filled name="smartphone" color={look.tone} size={size} />}>Screen time</TileName>
          {/* Twice as high as the bars, so that they grow from their foot. */}
          <Moving page="rest" style={[styles.layer, { left: 16 * k, top: 38 * k, height: 88 * k }]} moves={{ scaleY: [-0.7, 0.1, 0, 1] }}>
            <Svg width={140 * k} height={44 * k} viewBox="0 0 140 44">
              <Path d={BARS} fill={look.tone} fillOpacity={0.4} />
              <Path d={BAR_NOW} fill={look.tone} />
            </Svg>
          </Moving>
          <TileNote>Pauses apps you pick</TileNote>
        </Tile>
      ) : null}
      {hasAssistant ? (
        <Tile from={-60} place={tile('both', 259, 128)} round={even} label={`Assistant, ${assistantNote}. 2 eggs and toast: ${isLogged ? 'logged' : 'log 290 kcal'}. Nothing is saved until you say so.`} isPressed={isLogged} onPress={onLog}>
          <TileName icon={<Stroke name="spark" color={look.tone} size={23 * k} />}>Assistant</TileName>
          <Say numberOfLines={1} color={look.quiet} style={[type(14, 19), styles.note, { right: 16 * k, top: 13 * k }]}>{assistantNote}</Say>
          <Moving page="rest" style={[styles.chip, corners(21 * k, 21 * k, 21 * k, 7 * k), { left: 14 * k, top: 44 * k, height: 42 * k, paddingHorizontal: 15 * k, backgroundColor: look.open }]} moves={{ x: [-0.6, -40, 0, 0], opacity: [-0.6, 0, -0.1, 1] }}>
            <Say numberOfLines={1} style={type(15, 20)}>2 eggs and toast</Say>
          </Moving>
          <Moving page="rest" style={[styles.chip, { right: 12 * k, top: 44 * k, height: 42 * k, paddingLeft: 12 * k, paddingRight: 16 * k, gap: 7 * k, borderRadius: 21 * k, backgroundColor: isLogged ? look.open : look.tone }]} moves={{ x: [-0.45, 60, 0, 0], opacity: [-0.45, 0, 0, 1] }}>
            <Stroke name={isLogged ? 'tick' : 'plus'} color={addInk} size={19 * k} width={2.6} />
            <Say numberOfLines={1} color={addInk} style={type(15, 20, '700')}>{isLogged ? 'Logged' : 'Log 290 kcal'}</Say>
          </Moving>
          <TileNote>Nothing is saved until you say so</TileNote>
        </Tile>
      ) : null}
      <Tile from={110} place={tile('left', hasAssistant ? 390 : 259, 110)} round={corners(small, small, small, large)} label={hasAccount ? 'Documents: PDF, Word, books' : 'Backup: save a copy in Profile'}>
        <TileName icon={<MaterialSymbol filled name="folder" color={look.tone} size={size} />}>{hasAccount ? 'Documents' : 'Backup'}</TileName>
        {hasAccount ? (
          <Moving page="rest" style={[styles.middle, styles.layer, { left: undefined, right: 14 * k, top: 34 * k, width: 30 * k, height: 38 * k, borderRadius: 6 * k, backgroundColor: look.open }]} moves={{ y: [-0.5, 30, 0, 0] }}>
            <Svg width={30 * k} height={38 * k} viewBox="0 0 30 38">
              <Path d="M7 11H23M7 18H23M7 25H16" stroke={look.tone} strokeWidth={2.5} strokeLinecap="round" />
            </Svg>
          </Moving>
        ) : null}
        <TileNote>{hasAccount ? 'PDF, Word, books' : 'Saved from Profile'}</TileNote>
      </Tile>
      <Tile from={190} place={tile('right', hasAssistant ? 390 : 259, 110)} round={corners(small, small, large, small)} label="Reminders. Check in at 9:00 PM.">
        <TileName icon={<Animated.View style={swing}><MaterialSymbol filled name="notifications" color={look.tone} size={size} /></Animated.View>}>Reminders</TileName>
        <Say numberOfLines={1} style={[big, styles.note, { left: 16 * k, top: 38 * k }]}>9:00 PM</Say>
        <TileNote>Check in</TileNote>
      </Tile>
      {/* Its tile lies under the line, which is the widget's own. */}
      <Moving page="rest" pointerEvents="none" style={tile('both', 4, 133)} moves={{ x: [-1, -70, 0, 0, 1, 60] }}>
        <TileName icon={<MaterialSymbol filled name="leaderboard" color={look.tone} size={size} />}>{last}</TileName>
        <Say numberOfLines={1} style={[type(24, 28, '700'), styles.note, { right: 18 * k, top: 9 * k }]}>165</Say>
      </Moving>
    </>
  );
});

// ---- 8. What leaves the phone ----

const ROWS = { over: [26, 134], under: [302, 404] } as const;
/** From its place over the line to one below it. */
const FALL = 270;

function FactTile({ fact, side, top, height, drop, fade }: { fact: Fact; side: 'left' | 'right' | 'both'; top: number; height: number; drop?: boolean; fade?: boolean }) {
  const { look, drive } = useScene();
  const { tile, type, k } = useBoard();
  const from = side === 'right' ? 125 : 65;
  return (
    <Moving page="truth" pointerEvents="none" style={tile(side, top, height)} moves={{ x: [-1, from, 0, 0, 1, side === 'right' ? -89 : -44], opacity: [-0.8, 0, 0, 1, 0.55, 0] }}>
      <Moving by={drive.net} style={styles.button} moves={drop ? { y: [0, FALL, 1, 0] } : fade ? { opacity: [0, 0.72, 1, 1] } : { opacity: [0, 1, 1, 1] }}>
        <View accessible accessibilityLabel={`${fact.name}: ${fact.text}`} style={[styles.fact, { borderRadius: 26 * k, paddingHorizontal: 15 * k, paddingVertical: 12 * k, backgroundColor: look.tile }]}>
          <View style={[styles.factName, { gap: 8 * k }]}>
            <FactIcon name={fact.icon} color={look.tone} size={23 * k} />
            <Say numberOfLines={1} style={type(16, 20, '700')}>{fact.name}</Say>
          </View>
          <Say numberOfLines={2} color={look.quiet} style={type(14, 18)}>{fact.text}</Say>
        </View>
      </Moving>
    </Moving>
  );
}

const TruthOver = memo(function TruthOver({ hasInternet }: { hasInternet: boolean }) {
  const { look, edition } = useScene();
  const { type, k } = useBoard();
  const { above, below, over, under, moving } = truthOf(edition, hasInternet);
  const label = (text: string, top: number) => (
    <Say numberOfLines={1} color={look.tone} style={[type(15, 20, '700'), styles.note, { left: 24, top: top * k }]}>{text}</Say>
  );
  // The one that moves has the second row's left half to itself.
  const places = moving ? ([['left', 0], ['right', 0], ['right', 1]] as const) : ([['left', 0], ['right', 0], ['left', 1], ['right', 1]] as const);
  return (
    <>
      <Moving page="truth" pointerEvents="none" style={StyleSheet.absoluteFill} moves={{ opacity: [-0.5, 0, 0, 1, 0.5, 0] }}>
        {label(above, 0)}
        {label(below, 280)}
      </Moving>
      {over.map((fact, index) => <FactTile key={fact.name} fade fact={fact} side={places[index][0]} top={ROWS.over[places[index][1]]} height={102} />)}
      {under.map((fact, index) => <FactTile key={fact.name} fact={fact} side={under.length === 1 ? 'both' : index % 2 ? 'right' : 'left'} top={ROWS.under[index >> 1]} height={98} />)}
      {moving ? <FactTile drop fact={hasInternet ? moving.on : moving.off} side="left" top={ROWS.over[1]} height={102} /> : null}
    </>
  );
});

// ---- All of it ----

export interface OverState {
  isDone: boolean;
  amount: number;
  day: Day | null;
  isLocked: boolean;
  rest: RestState;
  hasInternet: boolean;
}

export interface OverActions {
  onDrink: () => void;
  onDay: (day: Day) => void;
  onFlip: () => void;
  onVault: () => void;
  onLog: () => void;
}

export const Over = memo(function Over({ isDone, amount, day, isLocked, rest, hasInternet, onDrink, onDay, onFlip, onVault, onLog }: OverState & OverActions) {
  const { frame } = useScene();
  const layers: Array<[PageId, ReactNode]> = [
    ['goal', <GoalOver key="goal" isDone={isDone} />],
    ['gym', <GymOver key="gym" />],
    ['food', <FoodOver key="food" amount={amount} onDrink={onDrink} />],
    ['walk', <WalkOver key="walk" />],
    ['days', <DaysOver key="days" day={day} onDay={onDay} />],
    ['friends', <FriendsOver key="friends" isLocked={isLocked} onFlip={onFlip} />],
    ['rest', <RestOver key="rest" {...rest} onVault={onVault} onLog={onLog} />],
    ['truth', <TruthOver key="truth" hasInternet={hasInternet} />],
  ];
  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: frame.art, width: frame.width, height: frame.height }]}>
      {layers.map(([page, layer]) => <PageLayer key={page} page={page}>{layer}</PageLayer>)}
    </View>
  );
});

/** The light touch every one of them answers with. */
export const touched = () => haptics.select();

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  row: { position: 'absolute', top: 0, flexDirection: 'row' },
  baseline: { flexDirection: 'row', alignItems: 'flex-end' },
  note: { position: 'absolute' },
  unwrapped: { minWidth: 140 },
  centered: { textAlign: 'center' },
  tight: { letterSpacing: -1 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  bubble: { justifyContent: 'center' },
  behind: { position: 'absolute', overflow: 'hidden' },
  call: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tile: { flex: 1, overflow: 'hidden' },
  name: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  chip: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  fact: { flex: 1, alignSelf: 'stretch', justifyContent: 'space-between' },
  factName: { flexDirection: 'row', alignItems: 'center' },
});
