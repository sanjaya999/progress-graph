/** The last page: the first goals, picked or written, and how far they could lift the line today. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Badge } from '../../components/Badge';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { PICKED_WEIGHT, TITLE_LENGTH, offered, startText } from '../../lib/welcome/goals';
import { dotsOf, pathOf, promiseOf } from '../../lib/welcome/line';
import { Moving, Say, Stroke, corners, useScene } from './parts';

export interface StartState {
  picks: readonly string[];
  own: readonly string[];
  /** Picks the account has, which can no longer be taken back here. */
  saved: readonly string[];
  isSaving: boolean;
  /** What stands over the button when something was not saved. */
  failure: string | null;
}

export interface StartActions {
  onPick: (title: string) => void;
  onWrite: (title: string) => void;
  onStart: () => void;
}

const FADE = 26;
const BUTTON = 72;

/** How much of the phone the keyboard covers, in dp. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => setHeight(endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

export const Start = memo(function Start({ picks, own, saved, isSaving, failure, onPick, onWrite, onStart }: StartState & StartActions) {
  const { frame, story, drive, front, isBuilt } = useScene();
  const at = story.pages.indexOf('start');
  const { width, height, ribbon } = frame;
  const isHere = front === 'start';
  const motion = useMemo(
    () => ({
      x: drive.s.interpolate({ inputRange: [at - 1, at], outputRange: [width, 0], extrapolate: 'clamp' }),
      // The goals come up with the ribbon's foot.
      y: drive.s.interpolate({ inputRange: [at - 1, at], outputRange: [height + 40 - ribbon, 0], extrapolate: 'clamp' }),
    }),
    [drive, at, width, height, ribbon],
  );
  const [button, setButton] = useState(BUTTON + 2 * SPACE.lg);
  const keyboard = useKeyboardHeight();
  const list = useRef<ScrollView>(null);
  // The field is the last of the list, so its end is what the keyboard must not cover.
  useEffect(() => {
    if (keyboard) list.current?.scrollToEnd({ animated: true });
  }, [keyboard]);
  if (at < 0 || !isBuilt('start')) return null;
  const quiet = { pointerEvents: isHere ? 'box-none' : 'none', importantForAccessibility: isHere ? 'auto' : 'no-hide-descendants', accessibilityElementsHidden: !isHere } as const;
  return (
    <Moving by={drive.leaving} {...quiet} style={StyleSheet.absoluteFill} moves={{ opacity: [0, 1, 0.35, 0] }}>
      <Animated.View pointerEvents="none" style={[styles.paper, { top: frame.paper, height: frame.paperHeight, width, transform: [{ translateX: motion.x }] }]}>
        <Worth picked={picks.length} />
      </Animated.View>
      <Animated.View pointerEvents="box-none" style={[styles.goals, { top: ribbon, transform: [{ translateY: motion.y }] }]}>
        <ScrollView ref={list} nestedScrollEnabled keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.list, { paddingBottom: keyboard ? keyboard + frame.bottom + SPACE.lg : button }]}>
          <Goals picks={picks} own={own} saved={saved} isSaving={isSaving} onPick={onPick} />
          <Writing isOff={isSaving} onWrite={onWrite} />
        </ScrollView>
      </Animated.View>
      {/* The button makes way while a goal is written. */}
      {keyboard ? null : <StartButton picked={picks.length} isSaving={isSaving} failure={failure} onStart={onStart} onSize={setButton} />}
    </Moving>
  );
});

// ---- The paper ----

const Worth = memo(function Worth({ picked }: { picked: number }) {
  const { look, frame } = useScene();
  const { width, paperHeight, paperBase } = frame;
  const points = useMemo(() => promiseOf(picked, frame), [picked, frame]);
  const [endX, endY] = points.at(-1) ?? [0, 0];
  const rows = Array.from({ length: Math.ceil(paperBase / FADE) }, (_, index) => paperBase - index * FADE);
  const columns = Array.from({ length: Math.ceil((width - 83) / 43) }, (_, index) => 83 + index * 43);
  return (
    <>
      {rows.map((y, index) => <View key={y} style={[styles.layer, { left: index ? 0 : 58, top: y, width, height: 1, backgroundColor: look.grid }]} />)}
      {columns.map((x) => <View key={x} style={[styles.layer, { left: x, width: 1, height: paperBase, backgroundColor: look.grid }]} />)}
      {picked ? (
        <Svg width={width} height={paperHeight} style={styles.layer}>
          <Path d={pathOf(points)} fill="none" stroke={look.tone} strokeWidth={3} strokeDasharray="0.1 8" strokeLinecap="round" />
          <Path d={dotsOf(points.slice(1, -1), 4.5) + dotsOf(points.slice(-1), 7)} fill={look.stage} stroke={look.tone} strokeWidth={2.5} />
        </Svg>
      ) : null}
      <Moving page="start" style={[styles.layer, { left: 24, top: paperBase + 13 }]} moves={{ opacity: [-0.3, 0, 0, 1] }}>
        <Say numberOfLines={1} color={look.quiet} style={styles.today}>100 today</Say>
      </Moving>
      {picked ? <Say numberOfLines={1} color={look.tone} style={[styles.promise, { left: endX + 15, top: endY - 14 }]}>{100 + PICKED_WEIGHT * picked}</Say> : null}
    </>
  );
});

// ---- The goals ----

const Goals = memo(function Goals({ picks, own, saved, isSaving, onPick }: Pick<StartState, 'picks' | 'own' | 'saved' | 'isSaving'> & Pick<StartActions, 'onPick'>) {
  const { look, frame } = useScene();
  const titles = offered(own);
  const rows = Math.ceil(titles.length / 2);
  const size = 16 * Math.min(frame.scale, 1.3);
  return (
    <View style={styles.grid}>
      {titles.map((title, index) => {
        const isPicked = picks.includes(title);
        const isSaved = saved.includes(title);
        const [row, isLeft] = [index >> 1, index % 2 === 0];
        const round = (isTop: boolean, left: boolean) => ((isTop ? row === 0 : row === rows - 1) && left === isLeft ? RADIUS.sheet : RADIUS.sm);
        return (
          <Pressable
            key={title}
            accessibilityRole="checkbox"
            accessibilityLabel={isSaved ? `${title}, saved` : title}
            accessibilityState={{ checked: isPicked, disabled: isSaved || isSaving }}
            disabled={isSaved || isSaving}
            onPress={() => onPick(title)}
            style={({ pressed }) => [styles.goal, corners(round(true, true), round(true, false), round(false, false), round(false, true)), { width: (frame.width - 2 * SPACE.lg - SPACE.xs) / 2, backgroundColor: isPicked ? look.picked : look.card, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          >
            <Badge shape="clover" size={44} type={16} fill={isPicked ? look.tone : look.badge} ink={isPicked ? look.onTone : look.ink} label={isPicked ? undefined : `+${PICKED_WEIGHT}`} icon={isPicked ? (ink) => <Stroke name="tick" color={ink} size={22} width={3} /> : undefined} />
            <Say numberOfLines={3} style={[styles.title, { fontSize: size, lineHeight: size * 1.31 }]}>{title}</Say>
          </Pressable>
        );
      })}
    </View>
  );
});

/** Empty again after each goal, as its `key` then changes. */
function Writing({ isOff, onWrite }: { isOff: boolean; onWrite: (title: string) => void }) {
  const { look } = useScene();
  const { mode } = useTheme();
  const [text, setText] = useState('');
  const isReady = text.trim() !== '' && !isOff;
  const write = () => {
    if (!isReady) return;
    onWrite(text);
    setText('');
  };
  return (
    <View style={[styles.writing, { backgroundColor: look.card }]}>
      <TextInput
        value={text}
        onChangeText={setText}
        editable={!isOff}
        accessibilityLabel="Write your own goal"
        placeholder="Or write your own"
        placeholderTextColor={look.hint}
        cursorColor={look.ink}
        keyboardAppearance={mode}
        maxLength={TITLE_LENGTH}
        maxFontSizeMultiplier={1.3}
        returnKeyType="done"
        onSubmitEditing={write}
        style={[styles.field, { color: look.ink }]}
      />
      <Pressable accessibilityRole="button" accessibilityLabel="Add this goal" accessibilityState={{ disabled: !isReady }} disabled={!isReady} onPress={write} style={[styles.add, { backgroundColor: isReady ? look.tone : look.badge }]}>
        <Stroke name="plus" color={isReady ? look.onTone : look.ink} size={23} width={2.5} />
      </Pressable>
    </View>
  );
}

// ---- The button ----

function StartButton({ picked, isSaving, failure, onStart, onSize }: { picked: number; isSaving: boolean; failure: string | null; onStart: () => void; onSize: (height: number) => void }) {
  const { look, frame } = useScene();
  const [height, setHeight] = useState(0);
  const color = picked ? look.onTone : look.ink;
  return (
    <Moving page="start" pointerEvents="box-none" style={styles.foot} moves={{ opacity: [-0.55, 0, 0, 1], y: [-1, 110, 0, 0] }}>
      <View
        pointerEvents="box-none"
        onLayout={({ nativeEvent }) => {
          setHeight(nativeEvent.layout.height);
          onSize(nativeEvent.layout.height);
        }}
        style={{ paddingTop: FADE, paddingHorizontal: SPACE.lg, paddingBottom: frame.foot }}
      >
        {height > 0 ? (
          <Svg pointerEvents="none" width={frame.width} height={height} style={styles.layer}>
            <Defs>
              <LinearGradient id="welcomeFade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={look.canvas} stopOpacity={0} />
                <Stop offset="0.26" stopColor={look.canvas} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width={frame.width} height={height} fill="url(#welcomeFade)" />
          </Svg>
        ) : null}
        {failure ? (
          <T maxFontSizeMultiplier={1.3} accessibilityRole="alert" accessibilityLiveRegion="polite" color={look.ink} style={styles.failure}>
            {failure}
          </T>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={startText(picked, failure !== null)}
          accessibilityState={{ busy: isSaving, disabled: isSaving }}
          disabled={isSaving}
          onPress={onStart}
          style={({ pressed }) => [styles.start, { backgroundColor: picked ? look.tone : look.picked, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
        >
          {isSaving ? <LoadingIndicator size={40} color={color} /> : (
            <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={color} style={styles.startName}>
              {startText(picked, failure !== null)}
            </T>
          )}
        </Pressable>
      </View>
    </Moving>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
  paper: { position: 'absolute', left: 0 },
  today: { fontSize: 14, lineHeight: 18, fontWeight: '400' },
  promise: { position: 'absolute', fontSize: 22, lineHeight: 26, fontWeight: '700' },
  goals: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  list: { paddingTop: 14, paddingHorizontal: SPACE.lg, gap: SPACE.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs },
  goal: { minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: SPACE.md, paddingVertical: 10 },
  title: { flex: 1, fontWeight: '500' },
  writing: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: SPACE.sm, borderRadius: RADIUS.sheet },
  field: { flex: 1, minHeight: 48, fontSize: 17, fontWeight: '500', paddingVertical: 0 },
  add: { width: 48, height: 48, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  failure: { paddingHorizontal: 6, paddingBottom: 10, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  start: { minHeight: BUTTON, borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  startName: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
});
