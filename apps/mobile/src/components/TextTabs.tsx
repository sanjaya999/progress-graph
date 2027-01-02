/**
 * Tabs that are only words, with a short line that slides under the chosen one. `fill` shares the
 * width equally and keeps the line short; without it each tab takes its own width, side by side.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { haptics } from '../lib/haptics';
import { glide, motionOff } from '../lib/motion';
import { slidePath } from '../lib/slidePath';
import type { Edges } from '../lib/slidePath';
import { useTheme } from '../lib/theme';
import { GUTTER, SPACE } from '../lib/tokens';
import { SlidingPill } from './SlidingPill';
import { T } from './ui';

export interface TextTab<Value extends string> {
  value: Value;
  label: string;
  /** A small number after the label. */
  count?: number;
}

const HEIGHT = 48;
const LINE = 3;
/** The short line under a tab of `fill`, and how much longer it gets on its way. */
const SHORT = 24;
const REACH = 26;
const GAP = 24;
/** What a tab that is not chosen keeps of its strength. */
const RESTING = 0.62;

/** Rough widths at 16 dp, bold, with the count: only to make room on narrow phones. */
const roughly = ({ label, count }: TextTab<string>) => label.length * 8.8 + (count === undefined ? 0 : 14 + String(count).length * 8);

export function TextTabs<Value extends string>({
  options,
  value,
  onChange,
  label,
  color,
  size = 16,
  fill = false,
  width: given,
  scroll,
}: {
  options: ReadonlyArray<TextTab<Value>>;
  value: Value;
  onChange: (value: Value) => void;
  /** What the tabs choose, read out. */
  label: string;
  /** The line; the theme's color unless given. */
  color?: string;
  size?: 16 | 17 | 22;
  fill?: boolean;
  /** With `fill`: the row's width, the screen less 16 on both sides unless given. */
  width?: number;
  /** The pager under the tabs: the line then follows its scroll position instead of moving by itself. */
  scroll?: { x: Animated.Value; page: number };
}) {
  const { colors } = useTheme();
  const window = useWindowDimensions();
  const width = given ?? window.width - 2 * SPACE.lg;
  const cell = width / options.length;
  const chosen = Math.max(0, options.findIndex((option) => option.value === value));
  // One string, so a list made anew on every render does not start the line's way anew.
  const names = options.map((option) => option.value).join('\n');

  const [places, setPlaces] = useState<Readonly<Record<string, Edges>>>({});
  const stops = useMemo(
    () => names.split('\n').map((name, index): Edges => {
      const middle = (index + 0.5) * cell;
      return fill ? { left: middle - SHORT / 2, right: middle + SHORT / 2 } : places[name] ?? { left: 0, right: 0 };
    }),
    [names, fill, cell, places],
  );
  const placed = fill || options.every((option) => places[option.value]);

  const [own] = useState(() => new Animated.Value(chosen));
  const follows = Boolean(scroll);
  useEffect(() => (follows ? undefined : glide(own, chosen)), [own, chosen, follows]);
  const at = scroll?.x ?? own;
  const page = scroll?.page ?? 1;
  const edges = useMemo(() => {
    const path = slidePath(stops, fill ? REACH : 0);
    const along = (outputRange: number[]) =>
      at.interpolate({ inputRange: path.at.map((place) => place * page), outputRange, extrapolate: 'clamp' });
    return { left: along(path.left), right: along(path.right) };
  }, [at, page, stops, fill]);
  const strength = useMemo(
    () => names.split('\n').map((_, index) =>
      at.interpolate({ inputRange: [(index - 1) * page, index * page, (index + 1) * page], outputRange: [RESTING, 1, RESTING], extrapolate: 'clamp' })),
    [at, page, names],
  );

  // A chosen tab past the edge comes into view.
  const row = useRef<ScrollView>(null);
  const start = stops[chosen]?.left ?? 0;
  useEffect(() => {
    if (!fill) row.current?.scrollTo({ x: Math.max(0, start - GUTTER), animated: !motionOff() });
  }, [fill, start]);

  const room = fill ? cell / Math.max(...options.map(roughly)) : 1.3;
  const fits = Math.min(1, room);
  const grows = Math.max(1, Math.min(1.3, room));
  const total = fill ? width : Math.max(1, ...stops.map((stop) => stop.right));
  const tabs = (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.row, fill ? { width } : styles.hug]}>
      {options.map((option, index) => (
        <Pressable
          key={option.value}
          accessibilityRole="tab"
          accessibilityLabel={option.count === undefined ? option.label : `${option.label}, ${option.count}`}
          accessibilityState={{ selected: index === chosen }}
          onPress={() => {
            haptics.select();
            onChange(option.value);
          }}
          onLayout={fill ? undefined : ({ nativeEvent: { layout } }) => {
            const next = { left: layout.x, right: layout.x + layout.width };
            setPlaces((all) => (all[option.value]?.left === next.left && all[option.value].right === next.right ? all : { ...all, [option.value]: next }));
          }}
          style={[styles.tab, fill && { width: cell }]}
        >
          <Animated.View style={{ opacity: strength[index] }}>
            <T numberOfLines={1} maxFontSizeMultiplier={grows} style={{ fontSize: size * fits, lineHeight: size * 1.4, fontWeight: '700', letterSpacing: size === 22 ? -0.2 : 0 }}>
              {option.label}
              {option.count === undefined ? null : (
                <T maxFontSizeMultiplier={grows} style={{ fontSize: (size - 2) * fits, fontWeight: '500' }}>{` \u2009${option.count}`}</T>
              )}
            </T>
          </Animated.View>
        </Pressable>
      ))}
      {placed ? (
        <View pointerEvents="none" style={[styles.line, { width: total }]}>
          <SlidingPill left={edges.left} right={edges.right} width={total} height={LINE} color={color ?? colors.primary}>
            {null}
          </SlidingPill>
        </View>
      ) : null}
    </View>
  );
  if (fill) return tabs;
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.inside}>
      {tabs}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  inside: { paddingHorizontal: GUTTER },
  row: { height: HEIGHT, flexDirection: 'row' },
  hug: { gap: GAP },
  tab: { height: HEIGHT, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 0, bottom: SPACE.xs, height: LINE },
});
