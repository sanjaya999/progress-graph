import { Redirect, Tabs } from 'expo-router';
import {
  ChartNoAxesColumn,
  Dumbbell,
  FolderOpen,
  Footprints,
  House,
  ListChecks,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Utensils,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { inSession, useAuth } from '../../src/lib/auth';
import type { TabName } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
import { useBarTabs } from '../../src/lib/useBarTabs';
import { useTheme } from '../../src/lib/theme';
import { RADIUS } from '../../src/lib/tokens';

/** `indicator` draws the Material 3 active pill; the icon box is smaller, so the pill overflows it evenly. */
function tabIcon(Icon: LucideIcon, indicator: ColorValue | null) {
  return ({ color, focused }: { color: string; focused: boolean }) => {
    const icon = <Icon size={24} color={color} strokeWidth={focused ? 2.5 : 1.8} />;
    if (!indicator || !focused) return icon;
    return <View style={[styles.indicator, { backgroundColor: indicator }]}>{icon}</View>;
  };
}

/** Every tab in bar order; `useBarTabs` picks which are shown. */
const TABS: ReadonlyArray<{ name: TabName; title: string; icon: LucideIcon }> = [
  { name: 'index', title: 'Overview', icon: House },
  { name: 'plans', title: 'Plans', icon: ListChecks },
  { name: 'gym', title: 'Gym', icon: Dumbbell },
  { name: 'nutrition', title: 'Nutrition', icon: Utensils },
  { name: 'walk', title: 'Walk', icon: Footprints },
  { name: 'phone', title: 'Screen time', icon: Smartphone },
  { name: 'vault', title: 'Vault', icon: ShieldCheck },
  { name: 'files', title: 'Documents', icon: FolderOpen },
  { name: 'chat', title: 'Chat', icon: MessageCircle },
  { name: 'analytics', title: 'Analytics', icon: ChartNoAxesColumn },
];

export default function TabsLayout() {
  const { status } = useAuth();
  const { ready } = usePreferences();
  const shown = useBarTabs();
  const { colors, surfaces, isMaterialYou } = useTheme();
  const insets = useSafeAreaInsets();
  if (!inSession(status)) return <Redirect href="/login" />;
  // One storage read: avoids showing a tab that is switched off.
  if (!ready) return null;
  const indicator = isMaterialYou ? surfaces.indicator : null;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Shown tabs mount up front so their cached data and avatar are drawn before the first tap.
        // Loads stay focus-gated in `useResource`.
        lazy: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.ink2,
        tabBarHideOnKeyboard: true,
        sceneStyle: { backgroundColor: surfaces.canvas },
        // Edge to edge with a single hairline on top; Material You uses a tonal bar instead.
        tabBarStyle: {
          backgroundColor: surfaces.bar,
          borderTopColor: colors.hairline,
          borderTopWidth: isMaterialYou ? 0 : 1,
          elevation: 0,
          height: 66 + insets.bottom,
          paddingTop: 6,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {TABS.map((tab) => {
        const visible = shown.includes(tab.name);
        return (
          <Tabs.Screen
            key={tab.name}
            name={tab.name}
            options={{
              title: tab.title,
              tabBarIcon: tabIcon(tab.icon, indicator),
              href: visible ? undefined : null,
              // Hidden tabs never mount.
              lazy: !visible,
            }}
          />
        );
      })}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  indicator: { width: 56, height: 30, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
