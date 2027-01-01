/** The day in words: reflection and gratitude as two pages, under a switch whose pill follows them. */
import type { NoteField } from '@progress-graph/core';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

import { MaterialSymbol } from '../../components/MaterialSymbol';
import type { SymbolName } from '../../components/MaterialSymbol';
import { SLIDE_SPRING, SlidingPill } from '../../components/SlidingPill';
import { ErrorBanner, T } from '../../components/ui';
import { draggedTo, nearestSide, pillPath } from '../../lib/notePill';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { useDailyNote } from './useDailyNote';

const SIDES: ReadonlyArray<{ field: NoteField; name: string; icon: SymbolName; question: string }> = [
  { field: 'content', name: 'Reflection', icon: 'edit', question: 'How was today?' },
  { field: 'gratitude', name: 'Gratitude', icon: 'favorite', question: 'What are you grateful for?' },
];

const SWITCH_HEIGHT = 52;
const SWITCH_INSET = 4;
const PILL_HEIGHT = SWITCH_HEIGHT - 2 * SWITCH_INSET;
const PAGE_HEIGHT = 128;
/** A finger that moves less is a tap. */
const DRAG_SLOP = 5;
/** Still for this long with no finger on it, the pager has stopped. */
const STOPPED_MS = 160;

/** `width` is the screen's; `version` changes when the page is refreshed. */
export const NoteCard = memo(function NoteCard({ dateKey, version, width }: { dateKey: string; version: number; width: number }) {
  const { colors, surfaces, mode } = useTheme();
  const note = useDailyNote(dateKey, version);
  const page = width - 2 * SPACE.lg - 2 * SPACE.sm;

  const pager = useRef<ScrollView>(null);
  const inputs = useRef<Array<TextInput | null>>([null, null]);
  /** The side being written on. */
  const writing = useRef<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [side, setSide] = useState<0 | 1>(0);
  /** Where the pager is, for the switch's drag. */
  const at = useRef(0);
  const [slide] = useState(() => new Animated.Value(0));

  const pageRef = useRef(page);
  pageRef.current = page;
  const scrollTo = useCallback((x: number, animated: boolean) => pager.current?.scrollTo({ x, animated }), []);

  // The side a tap sends it to, until it is there or a finger takes over. A busy phone reports the way
  // there so late that it looks stopped.
  const aim = useRef<0 | 1 | null>(null);

  // A touch while the page still slides can stop it halfway, and Android leaves it there.
  const held = useRef({ touch: false, drag: false, pill: false });
  const stopped = useRef<ReturnType<typeof setTimeout>>();
  const settleSoon = useCallback(() => {
    clearTimeout(stopped.current);
    stopped.current = setTimeout(() => {
      const { touch, drag, pill } = held.current;
      if (touch || drag || pill) return;
      const x = (aim.current ?? nearestSide(at.current, pageRef.current)) * pageRef.current;
      if (Math.abs(at.current - x) >= 1) scrollTo(x, true);
    }, STOPPED_MS);
  }, [scrollTo]);
  useEffect(() => () => clearTimeout(stopped.current), []);
  const hold = useCallback(
    (by: keyof typeof held.current, on: boolean) => {
      // A new touch means the last drag is over, even if Android never said so.
      if (by === 'touch' && on) held.current.drag = false;
      if (on) aim.current = null;
      held.current[by] = on;
      if (!on) settleSoon();
    },
    [settleSoon],
  );
  const turnTo = useCallback(
    (next: 0 | 1) => {
      aim.current = next;
      scrollTo(next * pageRef.current, true);
      settleSoon();
    },
    [scrollTo, settleSoon],
  );

  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { x: slide } } }], {
      useNativeDriver: true,
      listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { x } = nativeEvent.contentOffset;
        at.current = x;
        if (aim.current !== null && Math.abs(x - aim.current * pageRef.current) < 1) aim.current = null;
        settleSoon();
        const next = nearestSide(x, pageRef.current);
        setSide(next);
        // The keyboard stays with the page on screen, so words never land on the other one.
        const arrived = Math.abs(x - next * pageRef.current) < 1;
        if (arrived && writing.current !== null && writing.current !== next) inputs.current[next]?.focus();
      },
    }),
  );

  // A new width, such as an unfolded phone, keeps the side.
  const sideRef = useRef(side);
  sideRef.current = side;
  useEffect(() => scrollTo(sideRef.current * page, false), [page, scrollTo]);

  const saved = note[SIDES[side].field].saved;
  const [savedOpacity] = useState(() => new Animated.Value(saved ? 1 : 0));
  useEffect(() => {
    Animated.spring(savedOpacity, { ...SLIDE_SPRING, toValue: saved ? 1 : 0 }).start();
  }, [savedOpacity, saved]);

  return (
    <>
      <ErrorBanner message={note.error} onRetry={note.reload} />
      <View style={[styles.card, { backgroundColor: surfaces.card }]}>
        <NoteSwitch page={page} side={side} slide={slide} at={at} scrollTo={scrollTo} turnTo={turnTo} hold={hold} />
        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={1}
          onScroll={onScroll}
          onTouchStart={() => hold('touch', true)}
          onTouchEnd={() => hold('touch', false)}
          onTouchCancel={() => hold('touch', false)}
          onScrollBeginDrag={() => hold('drag', true)}
          onScrollEndDrag={() => hold('drag', false)}
          style={{ width: page, height: PAGE_HEIGHT }}
        >
          {SIDES.map(({ field, question }, index) => (
            <TextInput
              key={`${dateKey}:${field}`}
              ref={(input) => {
                inputs.current[index] = input;
              }}
              multiline
              maxLength={10_000}
              editable={note.ready}
              accessibilityLabel={question}
              placeholder={question}
              placeholderTextColor={colors.ink2}
              selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
              cursorColor={colors.ink}
              keyboardAppearance={mode}
              value={note[field].text}
              onChangeText={(text) => note.write(field, text)}
              onFocus={() => {
                writing.current = index;
                setFocused(true);
              }}
              onBlur={() => {
                if (writing.current === index) {
                  writing.current = null;
                  setFocused(false);
                }
                note.save();
              }}
              style={[styles.input, { width: page, color: colors.ink }]}
            />
          ))}
        </Animated.ScrollView>
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.saved, { opacity: savedOpacity }]}
        >
          <T maxFontSizeMultiplier={1.2} color={colors.ink2} style={styles.savedText}>
            Saved
          </T>
        </Animated.View>
        {focused ? <View pointerEvents="none" style={[styles.ring, { borderColor: colors.primary }]} /> : null}
      </View>
    </>
  );
});

const NoteSwitch = memo(function NoteSwitch({
  page,
  side,
  slide,
  at,
  scrollTo,
  turnTo,
  hold,
}: {
  page: number;
  side: 0 | 1;
  slide: Animated.Value;
  at: { readonly current: number };
  scrollTo: (x: number, animated: boolean) => void;
  turnTo: (side: 0 | 1) => void;
  /** Keeps the page where the pill is dragged, until the finger lifts. */
  hold: (by: 'pill', on: boolean) => void;
}) {
  const { colors, surfaces } = useTheme();
  const inside = page - 2 * SWITCH_INSET;
  const half = inside / 2;
  const edges = useMemo(() => {
    const path = pillPath(page, half);
    const along = (outputRange: number[]) => slide.interpolate({ inputRange: path.scroll, outputRange, extrapolate: 'clamp' });
    return { left: along(path.left), right: along(path.right) };
  }, [slide, page, half]);

  const size = useRef({ page, half });
  size.current = { page, half };
  const pan = useMemo(() => {
    let from = 0;
    let to = 0;
    const settle = () => {
      hold('pill', false);
      turnTo(nearestSide(to, size.current.page));
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => {
        hold('pill', true);
        from = at.current;
        to = from;
      },
      onPanResponderMove: (_, { dx }) => {
        to = draggedTo(from, dx, size.current.page, size.current.half);
        scrollTo(to, false);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    });
  }, [at, scrollTo, turnTo, hold]);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel="What to write"
      style={[styles.switch, { backgroundColor: surfaces.canvas }]}
      {...pan.panHandlers}
    >
      {SIDES.map((item, index) => (
        <Pressable
          key={item.field}
          accessibilityRole="tab"
          accessibilityLabel={item.name}
          accessibilityState={{ selected: side === index }}
          onPress={() => turnTo(index === 0 ? 0 : 1)}
        >
          <Side icon={item.icon} name={item.name} width={half} height={SWITCH_HEIGHT} color={colors.ink2} />
        </Pressable>
      ))}
      <View pointerEvents="none" style={styles.pill}>
        <SlidingPill left={edges.left} right={edges.right} width={inside} height={PILL_HEIGHT} color={surfaces.primary}>
          <View style={styles.sides}>
            {SIDES.map((item) => (
              <Side key={item.field} icon={item.icon} name={item.name} width={half} height={PILL_HEIGHT} color={colors.onPrimary} filled />
            ))}
          </View>
        </SlidingPill>
      </View>
    </View>
  );
});

function Side({ icon, name, width, height, color, filled }: { icon: SymbolName; name: string; width: number; height: number; color: string; filled?: boolean }) {
  return (
    <View style={[styles.side, { width, height }]}>
      <MaterialSymbol name={icon} color={color} size={20} filled={filled} />
      <T numberOfLines={1} maxFontSizeMultiplier={1.2} color={color} style={styles.sideName}>
        {name}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: SPACE.lg, padding: SPACE.sm, borderRadius: RADIUS.sheet },
  switch: { flexDirection: 'row', height: SWITCH_HEIGHT, paddingHorizontal: SWITCH_INSET, borderRadius: RADIUS.pill },
  pill: { position: 'absolute', left: SWITCH_INSET, top: SWITCH_INSET, right: SWITCH_INSET, bottom: SWITCH_INSET },
  sides: { flexDirection: 'row' },
  side: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm },
  sideName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  input: {
    height: PAGE_HEIGHT,
    paddingHorizontal: SPACE.lg,
    paddingTop: 14,
    paddingBottom: 0,
    fontSize: 18,
    lineHeight: 26,
    textAlignVertical: 'top',
  },
  saved: { position: 'absolute', right: 24, bottom: SPACE.md },
  savedText: { fontSize: 13, lineHeight: 18 },
  ring: { position: 'absolute', left: -2, top: -2, right: -2, bottom: -2, borderWidth: 2, borderRadius: RADIUS.sheet + 2 },
});
