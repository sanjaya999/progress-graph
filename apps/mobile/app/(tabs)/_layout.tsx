import { Redirect, Tabs } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ComponentProps, MutableRefObject } from 'react';
import { BackHandler } from 'react-native';

import { BottomBar, useBarSpace } from '../../src/components/BottomBar';
import type { BarTab, TabBarProps } from '../../src/components/BottomBar';
import { inSession, useAuth } from '../../src/lib/auth';
import { FEATURES } from '../../src/lib/features';
import { useKeyboardUp } from '../../src/lib/hooks';
import { backTo, stepTo } from '../../src/lib/navTabs';
import type { Choice, TabName } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { TabPage, WayProvider, useBar } from '../../src/lib/useBarTabs';
import type { Way } from '../../src/lib/useBarTabs';
import { useTabsHeld } from '../../src/lib/welcome/session';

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
  const held = useTabsHeld();
  const bar = useBar();
  if (!inSession(status)) return <Redirect href="/login" />;
  // Storage reads: they avoid showing a tab that is switched off or was not chosen.
  if (!ready || !bar.ready || held) return null;
  return <AllTabs />;
}

function AllTabs() {
  const { tabs, modules } = useBar();
  const moves = useRef<Way>({ open: () => {}, back: () => false });
  const way = useMemo<Way>(() => ({ open: (tab) => moves.current.open(tab), back: () => moves.current.back() }), []);
  const { surfaces } = useTheme();
  const barSpace = useBarSpace();
  // The bar makes way while typing.
  const typing = useKeyboardUp();
  return (
    <WayProvider value={way}>
      <Tabs
        tabBar={({ state, navigation }) => <Bar state={state} navigation={navigation} hidden={typing} moves={moves} />}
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
    </WayProvider>
  );
}

type BarProps = Pick<TabBarProps, 'state' | 'navigation'> & { hidden: boolean; moves: MutableRefObject<Way> };

/** The bar, and how the tabs are changed from elsewhere. It stays while typing, when nothing of it shows, so that the way back is kept. */
function Bar({ state, navigation, hidden, moves }: BarProps) {
  const { tabs } = useBar();
  const focused = state.routes[state.index].name as TabName;
  /** The pages gone through since the last tab of the bar. */
  const trail = useRef<TabName[]>([]);
  useLayoutEffect(() => {
    trail.current = stepTo(trail.current, focused, tabs);
  }, [focused, tabs]);
  useLayoutEffect(() => {
    const open = (tab: TabName) => navigation.navigate(tab);
    const back = () => {
      const below = navigation.getParent();
      // The tabs were opened over another page, such as the profile: then that page is where it came from.
      if (trail.current.length === 1 && below?.canGoBack()) {
        below.goBack();
        return true;
      }
      const to = backTo(trail.current, tabs);
      if (to) open(to);
      return to !== null;
    };
    moves.current = { open, back };
  }, [moves, navigation, tabs]);

  // Android's back from a page outside the bar. Set once, so that what a page does with back itself comes first.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => navigation.isFocused() && moves.current.back());
    return () => subscription.remove();
  }, [navigation, moves]);

  const shown = useMemo(() => tabs.flatMap((name) => TAB.get(name) ?? []), [tabs]);
  return hidden ? null : <BottomBar state={state} navigation={navigation} tabs={shown} />;
}
