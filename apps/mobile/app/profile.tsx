/** Profile and settings, laid out after design/references/airbnb-profile.jpg. */
import { Redirect, router } from 'expo-router';
import { Bell, Dumbbell, LayoutGrid, LogOut, Moon, Palette, Scale, Server, Utensils } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Platform, Switch, View } from 'react-native';

import { ModalScreen } from '../src/components/ModalScreen';
import { Avatar, Divider, GUTTER, IconButton, ListRow, Row, Section, Segmented, T } from '../src/components/ui';
import { AppUpdateSection } from '../src/features/AppUpdate';
import { ServerUrlForm } from '../src/features/ServerUrlForm';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { haptics, toast } from '../src/lib/haptics';
import { useResource, useToday } from '../src/lib/hooks';
import { usePreferences } from '../src/lib/preferences';
import { useTheme } from '../src/lib/theme';
import { refreshWidgets } from '../src/widgets/refreshWidgets';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

export default function Profile() {
  const { status, user, logout } = useAuth();
  const { colors, surfaces, mode, setMode, materialYou, setMaterialYou, shadow } = useTheme();
  const today = useToday();
  const { preferences, updatePreferences } = usePreferences();
  const [showServer, setShowServer] = useState(false);
  const summary = useResource(`profile:${today}`, () => api.widgetSummary(today));

  if (status !== 'signedIn') return <Redirect href="/login" />;

  const card = [
    shadow,
    { backgroundColor: surfaces.raised, borderRadius: 26, borderWidth: 1, borderColor: colors.hairline },
  ];

  const refresh = async () => {
    const count = await refreshWidgets();
    toast(count ? `Refreshed ${count} ${count === 1 ? 'widget' : 'widgets'}` : 'No widgets on your home screen yet');
  };

  const moduleSwitch = (label: string, value: boolean, onChange: (value: boolean) => void) => (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={(next) => {
        haptics.select();
        onChange(next);
      }}
      trackColor={{ true: surfaces.primary, false: colors.strong }}
      thumbColor={value ? colors.onPrimary : '#FFFFFF'}
    />
  );

  return (
    <ModalScreen
      title="Profile"
      action={<IconButton icon={Bell} label="Reminders" size={36} onPress={() => router.push('/reminders')} />}
    >
      <View style={{ paddingHorizontal: GUTTER, gap: 16, paddingTop: GUTTER, paddingBottom: 16 }}>
        <View style={[card, { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 20, gap: 6 }]}>
          <Avatar name={user?.name} uri={user?.avatarUrl} size={112} />
          <T variant="title" style={{ marginTop: 12, textAlign: 'center' }}>
            {user?.name ?? 'Your account'}
          </T>
          <T variant="label">{user?.email ?? ''}</T>
        </View>

        <Row style={{ gap: 16 }}>
          {[
            { label: 'Day streak', value: summary.data ? String(summary.data.streakDays) : '—' },
            { label: 'All-time index', value: summary.data ? summary.data.momentumIndex.toFixed(1) : '—' },
          ].map((tile) => (
            <View key={tile.label} style={[card, { flex: 1, alignItems: 'center', paddingVertical: 24, gap: 6 }]}>
              <T variant="hero" numberOfLines={1} adjustsFontSizeToFit>
                {tile.value}
              </T>
              <T variant="strong">{tile.label}</T>
            </View>
          ))}
        </Row>
      </View>

      <Divider />
      <Section title="Modules & Units">
        <ListRow
          icon={Dumbbell}
          title="Gym Tracker"
          detail="Workouts, strength charts and records"
          right={moduleSwitch('Gym Tracker', preferences.gymEnabled, (gymEnabled) => updatePreferences({ gymEnabled }))}
        />
        <Divider inset={GUTTER} />
        <ListRow
          icon={Utensils}
          title="Nutrition Tracker"
          detail="Food, water and body weight"
          right={moduleSwitch('Nutrition Tracker', preferences.nutritionEnabled, (nutritionEnabled) =>
            updatePreferences({ nutritionEnabled }),
          )}
        />
        <Divider inset={GUTTER} />
        <ListRow
          icon={Scale}
          title="Weight Unit"
          detail="For lifting weights in the Gym tracker"
          right={
            <View style={{ width: 116 }}>
              <Segmented
                options={UNITS}
                value={preferences.weightUnit}
                onChange={(weightUnit) => updatePreferences({ weightUnit })}
              />
            </View>
          }
        />
      </Section>
      <Divider />

      <ListRow
        icon={Moon}
        title="Dark mode"
        right={
          <Switch
            accessibilityLabel="Dark mode"
            value={mode === 'dark'}
            onValueChange={(dark) => setMode(dark ? 'dark' : 'light')}
            trackColor={{ true: surfaces.primary, false: colors.strong }}
            thumbColor={mode === 'dark' ? colors.onPrimary : '#FFFFFF'}
          />
        }
      />
      {Platform.OS === 'android' ? (
        <>
          <Divider inset={GUTTER} />
          <ListRow
            icon={Palette}
            title="Material You"
            detail="Adapt colors & tabs to your Android wallpaper (Material 3)"
            right={
              <Row style={{ gap: 10 }}>
                <View
                  style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: surfaces.sunken }}
                >
                  <T variant="caption" style={{ fontWeight: '600' }}>
                    Experimental
                  </T>
                </View>
                {moduleSwitch('Material You', materialYou, setMaterialYou)}
              </Row>
            }
          />
        </>
      ) : null}
      <Divider inset={GUTTER} />
      <ListRow icon={Bell} title="Reminders" detail="Notifications on this phone" onPress={() => router.push('/reminders')} />
      <Divider inset={GUTTER} />
      <ListRow icon={Server} title="Server URL" onPress={() => setShowServer((value) => !value)} />
      {showServer ? (
        <View style={{ paddingHorizontal: GUTTER, paddingBottom: 16 }}>
          <ServerUrlForm />
        </View>
      ) : null}
      {Platform.OS === 'android' ? (
        <>
          <Divider inset={GUTTER} />
          <ListRow
            icon={LayoutGrid}
            title="Refresh Widgets"
            detail="Add them by long-pressing your home screen, then Widgets"
            onPress={refresh}
          />
        </>
      ) : null}
      <Divider inset={GUTTER} />
      <AppUpdateSection />
      <Divider inset={GUTTER} />
      <ListRow
        icon={LogOut}
        title="Sign Out"
        onPress={() =>
          Alert.alert('Sign out?', 'Reminders on this phone stop until you sign in again.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign Out', style: 'destructive', onPress: () => logout() },
          ])
        }
      />
    </ModalScreen>
  );
}
