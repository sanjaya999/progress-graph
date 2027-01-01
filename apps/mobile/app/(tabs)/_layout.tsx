import { Redirect, Tabs } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';

import { BottomBar, useBarSpace } from '../../src/components/BottomBar';
import type { BarTab } from '../../src/components/BottomBar';
import { inSession, useAuth } from '../../src/lib/auth';
import type { TabName } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
import { useBarTabs } from '../../src/lib/useBarTabs';
import { useTheme } from '../../src/lib/theme';

/** Every tab in bar order; `useBarTabs` picks which are shown. */
const TABS: readonly BarTab[] = [
  { name: 'index', title: 'Today', icon: 'home' },
  { name: 'plans', title: 'Plans', icon: 'flag' },
  { name: 'gym', title: 'Gym', icon: 'exercise' },
  { name: 'nutrition', title: 'Nutrition', icon: 'nutrition' },
  { name: 'walk', title: 'Walk', icon: 'directionsWalk' },
  { name: 'phone', title: 'Screen time', icon: 'smartphone' },
  { name: 'vault', title: 'Vault', icon: 'shieldLock' },
  { name: 'files', title: 'Documents', icon: 'folder' },
  { name: 'chat', title: 'Chat', icon: 'chatBubble' },
  { name: 'analytics', title: 'Analytics', icon: 'leaderboard' },
];

/** Tabs drawn to the bottom of the screen, under the bar. The others end above it. */
const UNDER_BAR: ReadonlySet<TabName> = new Set<TabName>(['index']);

/** The bar makes way while typing. */
function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setUp(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setUp(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return up;
}

export default function TabsLayout() {
  const { status } = useAuth();
  const { ready } = usePreferences();
  const shown = useBarTabs();
  const { surfaces } = useTheme();
  const barSpace = useBarSpace();
  const typing = useKeyboardUp();
  const barTabs = useMemo(() => TABS.filter((tab) => shown.includes(tab.name)), [shown]);
  if (!inSession(status)) return <Redirect href="/login" />;
  // One storage read: avoids showing a tab that is switched off.
  if (!ready) return null;

  return (
    <Tabs
      tabBar={({ state, navigation }) => (typing ? null : <BottomBar state={state} navigation={navigation} tabs={barTabs} />)}
      screenOptions={{
        headerShown: false,
        // Shown tabs mount up front so their cached data and avatar are drawn before the first tap.
        // Loads stay focus-gated in `useResource`.
        lazy: false,
      }}
    >
      {TABS.map(({ name, title }) => {
        const visible = shown.includes(name);
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              href: visible ? undefined : null,
              // Hidden tabs never mount.
              lazy: !visible,
              sceneStyle: { backgroundColor: surfaces.canvas, paddingBottom: typing || UNDER_BAR.has(name) ? 0 : barSpace },
            }}
          />
        );
      })}
    </Tabs>
  );
}
