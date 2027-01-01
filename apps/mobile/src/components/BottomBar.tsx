/** The floating bottom bar: icons, and one pill that slides to the chosen tab and opens its name. */
import type { Tabs } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BAR_GAP, BAR_HEIGHT, BAR_ICON, BAR_INSET, barLayout } from '../lib/barLayout';
import type { TabName } from '../lib/navTabs';
import { useTheme } from '../lib/theme';
import { SPACE } from '../lib/tokens';
import { MaterialSymbol } from './MaterialSymbol';
import type { SymbolName } from './MaterialSymbol';
import { SLIDE_SPRING, SlidingPill } from './SlidingPill';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export interface BarTab {
  name: TabName;
  title: string;
  icon: SymbolName;
}

const PILL_HEIGHT = BAR_HEIGHT - 2 * BAR_INSET;
const ICON_TOP = (PILL_HEIGHT - BAR_ICON) / 2;
/** On tablets the bar stays a bar instead of a line across the screen. */
const MAX_WIDTH = 480;
/** Used for the first frame, before the names are measured. */
const LETTER_WIDTH = 7.5;

/** What the bar covers at the bottom of the screen, with the gap above it. */
export function useBarSpace(): number {
  const insets = useSafeAreaInsets();
  return barBottom(insets.bottom) + BAR_HEIGHT + SPACE.sm;
}

const barBottom = (inset: number) => Math.max(inset + SPACE.sm, SPACE.lg);

export function BottomBar({ state, navigation, tabs }: Pick<TabBarProps, 'state' | 'navigation'> & { tabs: readonly BarTab[] }) {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const width = Math.min(window.width - 2 * SPACE.lg, MAX_WIDTH);
  const inner = width - 2 * BAR_INSET;
  const [measured, setMeasured] = useState<Partial<Record<TabName, number>>>({});

  const focused = state.routes[state.index].name;
  // A tab that was just switched off can still be on screen; the pill then waits at the first one.
  const active = Math.max(0, tabs.findIndex((tab) => tab.name === focused));
  const layout = useMemo(
    () => barLayout(inner, tabs.map((tab) => measured[tab.name] ?? tab.title.length * LETTER_WIDTH), active),
    [inner, tabs, measured, active],
  );

  const [motion] = useState(() => ({
    left: new Animated.Value(layout.left),
    right: new Animated.Value(layout.right),
    tabs: new Map<TabName, { x: Animated.Value; name: Animated.Value }>(),
  }));
  const motionOf = (name: TabName, index: number) => {
    let found = motion.tabs.get(name);
    if (!found) {
      found = { x: new Animated.Value(layout.icons[index]), name: new Animated.Value(index === active ? 1 : 0) };
      motion.tabs.set(name, found);
    }
    return found;
  };

  const settled = useRef(tabs[active]?.name);
  useEffect(() => {
    // Only a change of tab slides. A new width or a measured name takes its place at once.
    const slides = settled.current !== tabs[active]?.name;
    settled.current = tabs[active]?.name;
    const targets: Array<[Animated.Value, number]> = [
      [motion.left, layout.left],
      [motion.right, layout.right],
    ];
    tabs.forEach((tab, index) => {
      const own = motion.tabs.get(tab.name);
      if (own) targets.push([own.x, layout.icons[index]], [own.name, index === active ? 1 : 0]);
    });
    if (slides) Animated.parallel(targets.map(([value, toValue]) => Animated.spring(value, { ...SLIDE_SPRING, toValue }))).start();
    else for (const [value, toValue] of targets) value.setValue(toValue);
  }, [motion, layout, tabs, active]);

  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: barBottom(insets.bottom) }]}>
      <View style={[styles.bar, { width, backgroundColor: surfaces.bar }]}>
        {/* Kept apart from the bar, so a name's width never depends on the room it gets. */}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.measure}>
          {tabs.map(({ name, title }) => (
            <Text
              key={name}
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              onLayout={({ nativeEvent }) => {
                const next = Math.ceil(nativeEvent.layout.width);
                setMeasured((all) => (all[name] === next ? all : { ...all, [name]: next }));
              }}
              style={[styles.name, styles.measured]}
            >
              {title}
            </Text>
          ))}
        </View>

        <View style={styles.inside}>
          {tabs.map(({ name, icon }, index) => (
            <Animated.View key={name} pointerEvents="none" style={[styles.icon, { transform: [{ translateX: motionOf(name, index).x }] }]}>
              <MaterialSymbol name={icon} color={colors.ink2} size={BAR_ICON} />
            </Animated.View>
          ))}
          <SlidingPill left={motion.left} right={motion.right} width={inner} height={PILL_HEIGHT} color={surfaces.primary}>
            {tabs.map(({ name, title, icon }, index) => {
              const own = motionOf(name, index);
              return (
                <Animated.View key={name} style={[styles.icon, styles.named, { transform: [{ translateX: own.x }] }]}>
                  <MaterialSymbol name={icon} color={colors.onPrimary} size={BAR_ICON} filled />
                  <Animated.Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={[styles.name, { color: colors.onPrimary, opacity: own.name }]}
                  >
                    {title}
                  </Animated.Text>
                </Animated.View>
              );
            })}
          </SlidingPill>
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
                  style={{ width: layout.cells[index], height: PILL_HEIGHT }}
                />
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { height: BAR_HEIGHT, padding: BAR_INSET, borderRadius: BAR_HEIGHT / 2 },
  inside: { flex: 1 },
  touch: { ...StyleSheet.absoluteFillObject, flexDirection: 'row' },
  icon: { position: 'absolute', left: 0, top: ICON_TOP, height: BAR_ICON },
  named: { flexDirection: 'row', alignItems: 'center', gap: BAR_GAP },
  name: { fontSize: 14, fontWeight: '700' },
  measure: { position: 'absolute', left: 0, top: 0, width: 1000, opacity: 0, alignItems: 'flex-start' },
  measured: { position: 'absolute' },
});
