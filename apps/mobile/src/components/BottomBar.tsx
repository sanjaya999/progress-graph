/** The floating bottom bar: an icon and a name for every tab, and one pill that slides behind the chosen icon. While it is put together its free places are dashed. */
import type { Tabs } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePin } from '../features/all/usePin';
import { BAR_GAP, BAR_HEIGHT, BAR_ICON, BAR_INSET, BAR_NAME, BAR_PILL, barLayout } from '../lib/barLayout';
import { glide } from '../lib/motion';
import { FREE_PLACES, isChoice, markedTab } from '../lib/navTabs';
import type { TabName } from '../lib/navTabs';
import { useTheme } from '../lib/theme';
import { RADIUS, SPACE } from '../lib/tokens';
import { useBar, useBarEdit } from '../lib/useBarTabs';
import { MaterialSymbol } from './MaterialSymbol';
import type { SymbolName } from './MaterialSymbol';
import { SlidingPill } from './SlidingPill';
import { T } from './ui';

export type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export interface BarTab {
  name: TabName;
  /** Short: it stands under the icon, also on a narrow phone. */
  title: string;
  icon: SymbolName;
}

/** A tab, or a place of the two that holds none. */
type Slot = BarTab | { name: 'free1' | 'free2'; title: string; icon: SymbolName };

/** On tablets the bar stays a bar instead of a line across the screen. */
const MAX_WIDTH = 480;
/** The least room under the bar. */
const FLOAT = 14;
const INSIDE = BAR_HEIGHT - 2 * BAR_INSET;
/** The pill's top, so that it and the name under it stand in the middle. */
const PILL_TOP = (INSIDE - BAR_PILL.height - BAR_GAP - 16) / 2;
/** How far the bar rises while it is put together, and the line around it then. */
const LIFT = 6;
const EDGE = 2;
/** In a narrower tab the dashes keep to its edge, off its name. */
const ROOMY = 66;

/** What the bar covers at the bottom of the screen, with the gap above it. */
export function useBarSpace(): number {
  const insets = useSafeAreaInsets();
  return barBottom(insets.bottom) + BAR_HEIGHT + SPACE.sm;
}

const barBottom = (inset: number) => Math.max(inset + SPACE.sm, FLOAT);

export function BottomBar({ state, navigation, tabs }: Pick<TabBarProps, 'state' | 'navigation'> & { tabs: readonly BarTab[] }) {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const { tabs: names } = useBar();
  const [editing] = useBarEdit();
  const pin = usePin();
  const slots = useMemo<readonly Slot[]>(() => {
    const chosen = tabs.filter((tab) => isChoice(tab.name)).length;
    if (!editing || chosen >= FREE_PLACES) return tabs;
    const free = (['free1', 'free2'] as const).slice(chosen).map((name): Slot => ({ name, title: 'Free', icon: 'add' }));
    return [...tabs.slice(0, -1), ...free, ...tabs.slice(-1)];
  }, [tabs, editing]);
  const width = Math.min(window.width - 2 * SPACE.lg, MAX_WIDTH);
  const inner = width - 2 * BAR_INSET;
  const layout = useMemo(() => barLayout(inner, slots.length), [inner, slots.length]);

  const focused = state.routes[state.index].name as TabName;
  const marked = markedTab(focused, names);
  const active = Math.max(0, slots.findIndex((slot) => slot.name === marked));
  const place = layout.lefts[active];
  const [left] = useState(() => new Animated.Value(place));
  const right = useMemo(
    () => left.interpolate({ inputRange: [0, inner], outputRange: [layout.pill, inner + layout.pill] }),
    [left, inner, layout.pill],
  );
  const settled = useRef(slots[active]?.name);
  useEffect(() => {
    // Only a change of tab slides. A new width, or one tab more, takes its place at once.
    const slides = settled.current !== slots[active]?.name;
    settled.current = slots[active]?.name;
    if (slides) return glide(left, place);
    left.setValue(place);
  }, [left, place, slots, active]);

  const [edit] = useState(() => new Animated.Value(0));
  useEffect(() => glide(edit, editing ? 1 : 0), [edit, editing]);
  const moves = useMemo(
    () => ({
      lift: { transform: [{ translateY: edit.interpolate({ inputRange: [0, 1], outputRange: [0, -LIFT] }) }] },
      shown: { opacity: edit },
      pill: { opacity: edit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
    }),
    [edit],
  );

  /** While the bar is put together only the two chosen ones answer, by leaving. */
  const inkOf = (slot: Slot) => (editing && !isChoice(slot.name) ? colors.ink3 : colors.ink2);
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: barBottom(insets.bottom) }]}>
      <Animated.View style={[styles.bar, { width, backgroundColor: surfaces.bar }, moves.lift]}>
        <Animated.View pointerEvents="none" style={[styles.edge, { borderColor: colors.primary }, moves.shown]} />
        <Animated.View pointerEvents="none" style={[styles.slots, moves.shown]}>
          {slots.map((slot) => (
            <View key={slot.name} style={[styles.slot, { width: layout.cell }]}>
              {isTab(slot) && !isChoice(slot.name) ? null : <View style={[styles.dashes, layout.cell < ROOMY && styles.tight, { borderColor: colors.primary }]} />}
            </View>
          ))}
        </Animated.View>
        <Icons slots={slots} cell={layout.cell} color={inkOf} />
        <Animated.View pointerEvents="none" style={[styles.pill, moves.pill]}>
          <SlidingPill left={left} right={right} width={inner} height={BAR_PILL.height} color={surfaces.primary}>
            <Icons slots={slots} cell={layout.cell} color={() => colors.onPrimary} filled />
          </SlidingPill>
        </Animated.View>
        <View accessibilityRole="tablist" style={styles.touch}>
          {slots.map((slot, index) => {
            const selected = index === active && !editing;
            const name = (
              <T
                numberOfLines={1}
                maxFontSizeMultiplier={layout.name.growth}
                color={editing ? (isChoice(slot.name) ? colors.ink : colors.ink3) : selected ? colors.ink : colors.ink2}
                style={{ fontSize: layout.name.size, lineHeight: (layout.name.size * 16) / BAR_NAME, fontWeight: selected ? '700' : '500' }}
              >
                {slot.title}
              </T>
            );
            const style = [styles.tab, { width: layout.cell }];
            if (!isTab(slot)) return <View key={slot.name} style={style}>{name}</View>;
            const { name: tab, title } = slot;
            if (editing) {
              return (
                <Pressable
                  key={tab}
                  accessibilityRole="button"
                  accessibilityLabel={isChoice(tab) ? `Take ${title} out of the bar` : title}
                  accessibilityState={{ disabled: !isChoice(tab) }}
                  disabled={!isChoice(tab)}
                  onPress={() => isChoice(tab) && pin(tab)}
                  style={style}
                >
                  {name}
                </Pressable>
              );
            }
            const route = state.routes.find((candidate) => candidate.name === tab);
            if (!route) return null;
            return (
              <Pressable
                key={tab}
                accessibilityRole="tab"
                accessibilityLabel={title}
                accessibilityState={{ selected }}
                onPress={() => {
                  const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (focused !== tab && !event.defaultPrevented) navigation.navigate(route.name, route.params);
                }}
                style={style}
              >
                {name}
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
    </View>
  );
}

const isTab = (slot: Slot): slot is BarTab => slot.name !== 'free1' && slot.name !== 'free2';

/** The row of icons, drawn twice: resting, and filled inside the pill. */
function Icons({ slots, cell, color, filled }: { slots: readonly Slot[]; cell: number; color: (slot: Slot) => string; filled?: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.icons, !filled && styles.resting]}>
      {slots.map((slot) => (
        <View key={slot.name} style={[styles.icon, { width: cell }]}>
          <MaterialSymbol name={slot.icon} color={color(slot)} size={BAR_ICON} filled={filled} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { height: BAR_HEIGHT, borderRadius: RADIUS.bar },
  edge: { position: 'absolute', left: -EDGE, right: -EDGE, top: -EDGE, bottom: -EDGE, borderWidth: EDGE, borderRadius: RADIUS.bar + EDGE },
  slots: { position: 'absolute', left: BAR_INSET, top: BAR_INSET, flexDirection: 'row', height: INSIDE },
  slot: { paddingVertical: 2 },
  dashes: { flex: 1, marginHorizontal: 3, borderWidth: EDGE, borderStyle: 'dashed', borderRadius: RADIUS.add },
  tight: { marginHorizontal: -1, borderRadius: RADIUS.lg },
  pill: { position: 'absolute', left: BAR_INSET, top: BAR_INSET + PILL_TOP },
  icons: { flexDirection: 'row', height: BAR_PILL.height },
  resting: { position: 'absolute', left: BAR_INSET, top: BAR_INSET + PILL_TOP },
  icon: { alignItems: 'center', justifyContent: 'center' },
  touch: { position: 'absolute', left: BAR_INSET, top: BAR_INSET, flexDirection: 'row', height: INSIDE },
  tab: { height: INSIDE, alignItems: 'center', paddingTop: PILL_TOP + BAR_PILL.height + BAR_GAP },
});
