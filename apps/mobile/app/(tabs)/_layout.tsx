import { Redirect, Tabs } from 'expo-router';
import { ChartNoAxesColumn, Dumbbell, House, ListChecks, Utensils } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { inSession, useAuth } from '../../src/lib/auth';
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

export default function TabsLayout() {
  const { status } = useAuth();
  const { preferences, ready } = usePreferences();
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
        // Tabs mount up front so their cached data and avatar are drawn before the first tap.
        // Loads stay focus-gated in `useResource`; switched-off tabs stay lazy and never mount.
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
      <Tabs.Screen name="index" options={{ title: 'Overview', tabBarIcon: tabIcon(House, indicator) }} />
      <Tabs.Screen name="plans" options={{ title: 'Plans', tabBarIcon: tabIcon(ListChecks, indicator) }} />
      <Tabs.Screen
        name="gym"
        options={{
          title: 'Gym',
          tabBarIcon: tabIcon(Dumbbell, indicator),
          href: preferences.gymEnabled ? undefined : null,
          lazy: !preferences.gymEnabled,
        }}
      />
      <Tabs.Screen
        name="nutrition"
        options={{
          title: 'Nutrition',
          tabBarIcon: tabIcon(Utensils, indicator),
          href: preferences.nutritionEnabled ? undefined : null,
          lazy: !preferences.nutritionEnabled,
        }}
      />
      <Tabs.Screen
        name="analytics"
        options={{ title: 'Analytics', tabBarIcon: tabIcon(ChartNoAxesColumn, indicator) }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  indicator: { width: 56, height: 30, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
