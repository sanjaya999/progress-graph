import { Redirect, Tabs } from 'expo-router';
import { ChartNoAxesColumn, Dumbbell, House, ListChecks, Utensils } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../src/lib/auth';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';

function tabIcon(Icon: LucideIcon) {
  return ({ color, focused }: { color: string; focused: boolean }) => (
    <Icon size={24} color={color} strokeWidth={focused ? 2.5 : 1.8} />
  );
}

export default function TabsLayout() {
  const { status } = useAuth();
  const { preferences, ready } = usePreferences();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  if (status !== 'signedIn') return <Redirect href="/login" />;
  // One storage read: avoids showing a tab that is switched off.
  if (!ready) return null;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.ink2,
        tabBarHideOnKeyboard: true,
        sceneStyle: { backgroundColor: colors.canvas },
        // Edge to edge with a single hairline on top.
        tabBarStyle: {
          backgroundColor: colors.canvas,
          borderTopColor: colors.hairline,
          borderTopWidth: 1,
          elevation: 0,
          height: 66 + insets.bottom,
          paddingTop: 6,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Overview', tabBarIcon: tabIcon(House) }} />
      <Tabs.Screen name="plans" options={{ title: 'Plans', tabBarIcon: tabIcon(ListChecks) }} />
      <Tabs.Screen
        name="gym"
        options={{ title: 'Gym', tabBarIcon: tabIcon(Dumbbell), href: preferences.gymEnabled ? undefined : null }}
      />
      <Tabs.Screen
        name="nutrition"
        options={{
          title: 'Nutrition',
          tabBarIcon: tabIcon(Utensils),
          href: preferences.nutritionEnabled ? undefined : null,
        }}
      />
      <Tabs.Screen name="analytics" options={{ title: 'Analytics', tabBarIcon: tabIcon(ChartNoAxesColumn) }} />
    </Tabs>
  );
}
