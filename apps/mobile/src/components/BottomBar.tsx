/** The floating bottom bar: an icon and a name for every tab, and one pill that slides behind the chosen icon. */
import type { Tabs } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BAR_GAP, BAR_HEIGHT, BAR_ICON, BAR_INSET, BAR_NAME, BAR_PILL, barLayout } from '../lib/barLayout';
import { glide } from '../lib/motion';
import type { TabName } from '../lib/navTabs';
import { useTheme } from '../lib/theme';
import { RADIUS, SPACE } from '../lib/tokens';
import { MaterialSymbol } from './MaterialSymbol';
import type { SymbolName } from './MaterialSymbol';
import { SlidingPill } from './SlidingPill';
import { T } from './ui';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export interface BarTab {
  name: TabName;
  /** Short: it stands under the icon, also on a narrow phone. */
  title: string;
  icon: SymbolName;
}

/** On tablets the bar stays a bar instead of a line across the screen. */
const MAX_WIDTH = 480;
/** The least room under the bar. */
const FLOAT = 14;
const INSIDE = BAR_HEIGHT - 2 * BAR_INSET;
/** The pill's top, so that it and the name under it stand in the middle. */
const PILL_TOP = (INSIDE - BAR_PILL.height - BAR_GAP - 16) / 2;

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
  const width = Math.min(window.width - 2 * SPACE.lg, MAX_WIDTH);
  const inner = width - 2 * BAR_INSET;
  const layout = useMemo(() => barLayout(inner, tabs.length), [inner, tabs.length]);

  const focused = state.routes[state.index].name;
  // A tab that was just switched off can still be on screen; the pill then waits at the first one.
  const active = Math.max(0, tabs.findIndex((tab) => tab.name === focused));
  const place = layout.lefts[active];
  const [left] = useState(() => new Animated.Value(place));
  const right = useMemo(
    () => left.interpolate({ inputRange: [0, inner], outputRange: [layout.pill, inner + layout.pill] }),
    [left, inner, layout.pill],
  );
  const settled = useRef(tabs[active]?.name);
  useEffect(() => {
    // Only a change of tab slides. A new width, or one tab more, takes its place at once.
    const slides = settled.current !== tabs[active]?.name;
    settled.current = tabs[active]?.name;
    if (slides) return glide(left, place);
    left.setValue(place);
  }, [left, place, tabs, active]);

  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: barBottom(insets.bottom) }]}>
      <View style={[styles.bar, { width, backgroundColor: surfaces.bar }]}>
        <Icons tabs={tabs} cell={layout.cell} color={colors.ink2} />
        <View pointerEvents="none" style={styles.pill}>
          <SlidingPill left={left} right={right} width={inner} height={BAR_PILL.height} color={surfaces.primary}>
            <Icons tabs={tabs} cell={layout.cell} color={colors.onPrimary} filled />
          </SlidingPill>
        </View>
        <View accessibilityRole="tablist" style={styles.touch}>
          {tabs.map((tab, index) => {
            const route = state.routes.find((candidate) => candidate.name === tab.name);
            if (!route) return null;
            const selected = index === active;
            return (
              <Pressable
                key={tab.name}
                accessibilityRole="tab"
                accessibilityLabel={tab.title}
                accessibilityState={{ selected }}
                onPress={() => {
                  const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (focused !== tab.name && !event.defaultPrevented) navigation.navigate(route.name, route.params);
                }}
                style={[styles.tab, { width: layout.cell }]}
              >
                <T
                  numberOfLines={1}
                  maxFontSizeMultiplier={layout.name.growth}
                  color={selected ? colors.ink : colors.ink2}
                  style={{ fontSize: layout.name.size, lineHeight: (layout.name.size * 16) / BAR_NAME, fontWeight: selected ? '700' : '500' }}
                >
                  {tab.title}
                </T>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

/** The row of icons, drawn twice: resting, and filled inside the pill. */
function Icons({ tabs, cell, color, filled }: { tabs: readonly BarTab[]; cell: number; color: string; filled?: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.icons, !filled && styles.resting]}>
      {tabs.map(({ name, icon }) => (
        <View key={name} style={[styles.icon, { width: cell }]}>
          <MaterialSymbol name={icon} color={color} size={BAR_ICON} filled={filled} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { height: BAR_HEIGHT, borderRadius: RADIUS.bar },
  pill: { position: 'absolute', left: BAR_INSET, top: BAR_INSET + PILL_TOP },
  icons: { flexDirection: 'row', height: BAR_PILL.height },
  resting: { position: 'absolute', left: BAR_INSET, top: BAR_INSET + PILL_TOP },
  icon: { alignItems: 'center', justifyContent: 'center' },
  touch: { position: 'absolute', left: BAR_INSET, top: BAR_INSET, flexDirection: 'row', height: INSIDE },
  tab: { height: INSIDE, alignItems: 'center', paddingTop: PILL_TOP + BAR_PILL.height + BAR_GAP },
});
