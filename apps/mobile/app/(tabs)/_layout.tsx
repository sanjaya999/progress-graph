import { Redirect, Tabs } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import type { ComponentProps } from 'react';
import { BackHandler } from 'react-native';

import { BottomBar, useBarSpace } from '../../src/components/BottomBar';
import type { BarTab, TabBarProps } from '../../src/components/BottomBar';
import { inSession, useAuth } from '../../src/lib/auth';
import { FEATURES } from '../../src/lib/features';
import { useKeyboardUp } from '../../src/lib/hooks';
import { stepTo } from '../../src/lib/navTabs';
import type { Choice, TabName } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { BarProvider, TabPage, useBar } from '../../src/lib/useBarTabs';

const ofFeature = (name: Choice): BarTab => ({ name, title: FEATURES[name].short, icon: FEATURES[name].icon });
const TABS: readonly BarTab[] = [
  { name: 'index', title: 'Today', icon: 'home' },
  { name: 'plans', title: 'Plans', icon: 'flag' },
  ...(['gym', 'nutrition', 'walk', 'phone', 'vault', 'files', 'chat', 'messages', 'analytics'] as const).map(ofFeature),
  { name: 'all', title: 'All', icon: 'apps' },
];
const TAB = new Map(TABS.map((tab) => [tab.name, tab]));

/** The chat ends above the bar, as its writing field must stay in reach. The others run on under it. */
const ABOVE_BAR: ReadonlySet<TabName> = new Set<TabName>(['chat']);

const pageOf: ComponentProps<typeof Tabs>['screenLayout'] = ({ route, children }) => <TabPage name={route.name as TabName}>{children}</TabPage>;

export default function TabsLayout() {
  const { status } = useAuth();
  const { ready } = usePreferences();
  if (!inSession(status)) return <Redirect href="/login" />;
  // One storage read: avoids showing a tab that is switched off.
  if (!ready) return null;
  return (
    <BarProvider>
      <AllTabs />
    </BarProvider>
  );
}

function AllTabs() {
  const { tabs, modules } = useBar();
  const { surfaces } = useTheme();
  const barSpace = useBarSpace();
  // The bar makes way while typing.
  const typing = useKeyboardUp();
  return (
    <Tabs
      tabBar={({ state, navigation }) => <Bar state={state} navigation={navigation} hidden={typing} />}
      screenLayout={pageOf}
      screenOptions={{
        headerShown: false,
        // Shown tabs mount up front so their cached data and avatar are drawn before the first tap.
        // Loads stay focus-gated in `useResource`.
        lazy: false,
      }}
    >
      {TABS.map(({ name, title }) => {
        const shown = tabs.includes(name);
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              // The others mount when they are opened. Gym is there while it is on: it keeps a workout's notification in step.
              lazy: !(shown || (name === 'gym' && modules.gym === 'on')),
              sceneStyle: { backgroundColor: surfaces.canvas, paddingBottom: typing || !ABOVE_BAR.has(name) ? 0 : barSpace },
            }}
          />
        );
      })}
    </Tabs>
  );
}

/** The bar, and how the tabs are changed from elsewhere. It stays while typing, when nothing of it shows, so that the way back is kept. */
function Bar({ state, navigation, hidden }: Pick<TabBarProps, 'state' | 'navigation'> & { hidden: boolean }) {
  const { tabs, way, back } = useBar();
  const focused = state.routes[state.index].name as TabName;
  useLayoutEffect(() => {
    way.current.trail = stepTo(way.current.trail, focused, tabs);
  }, [way, focused, tabs]);
  useLayoutEffect(() => {
    way.current.go = (tab) => navigation.navigate(tab);
  }, [way, navigation]);

  // Android's back from a page outside the bar. Set once, so that what a page does with back itself comes first.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => navigation.isFocused() && back());
    return () => subscription.remove();
  }, [navigation, back]);

  const shown = useMemo(() => tabs.flatMap((name) => TAB.get(name) ?? []), [tabs]);
  return hidden ? null : <BottomBar state={state} navigation={navigation} tabs={shown} />;
}
