import { Redirect, Tabs } from 'expo-router';
import { ChartNoAxesColumn, House, ListChecks, UserRound } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { inSession, useAuth } from '../../src/lib/auth';
import { BAR_TABS, MODULE_ROUTES } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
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

const ICONS = { index: House, plans: ListChecks, analytics: ChartNoAxesColumn, profile: UserRound };

export default function TabsLayout() {
  const { status } = useAuth();
  const { ready } = usePreferences();
  const { colors, surfaces, isMaterialYou } = useTheme();
  const insets = useSafeAreaInsets();
  if (!inSession(status)) return <Redirect href="/login" />;
  // Resolve module preferences before handling a deep link.
  if (!ready) return null;
  const indicator = isMaterialYou ? surfaces.indicator : null;

  return (
    <Tabs
      backBehavior="history"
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
      {BAR_TABS.map(({ name, title }) => (
        <Tabs.Screen key={name} name={name} options={{ title, tabBarIcon: tabIcon(ICONS[name], indicator) }} />
      ))}
      {MODULE_ROUTES.map((name) => (
        <Tabs.Screen key={name} name={name} options={{ href: null, lazy: true }} />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  indicator: { width: 56, height: 30, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
