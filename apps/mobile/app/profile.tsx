/** Profile and settings, laid out after design/references/airbnb-profile.jpg. */
import { Redirect, router } from 'expo-router';
import {
  Bell,
  Dumbbell,
  FileText,
  FolderOpen,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Moon,
  Palette,
  Scale,
  Server,
  SlidersHorizontal,
  Utensils,
} from 'lucide-react-native';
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
import { RADIUS } from '../src/lib/tokens';
import { refreshWidgets } from '../src/widgets/refreshWidgets';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

export default function Profile() {
  const { status, user, logout } = useAuth();
  const { colors, surfaces, mode, setMode, materialYou, setMaterialYou } = useTheme();
  const today = useToday();
  const { preferences, updatePreferences } = usePreferences();
  const [showServer, setShowServer] = useState(false);
  const summary = useResource(`profile:${today}`, () => api.widgetSummary(today));

  if (status !== 'signedIn') return <Redirect href="/login" />;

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
      <View style={{ paddingHorizontal: GUTTER, paddingTop: GUTTER, paddingBottom: 20, gap: 24 }}>
        <Row style={{ gap: 16 }}>
          <Avatar name={user?.name} uri={user?.avatarUrl} size={72} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <T variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {user?.name ?? 'Your account'}
            </T>
            <T variant="label" numberOfLines={1}>
              {user?.email ?? ''}
            </T>
          </View>
        </Row>

        <Row>
          {[
            { label: 'Day streak', value: summary.data ? String(summary.data.streakDays) : '—' },
            { label: 'All-time index', value: summary.data ? summary.data.momentumIndex.toFixed(1) : '—' },
          ].map((stat, index) => (
            <View
              key={stat.label}
              style={[
                { flex: 1, gap: 4 },
                index > 0 && { borderLeftWidth: 1, borderLeftColor: colors.hairline, paddingLeft: GUTTER },
              ]}
            >
              <T variant="label">{stat.label}</T>
              <T variant="title" numberOfLines={1} adjustsFontSizeToFit>
                {stat.value}
              </T>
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

      <Section title="Miscellaneous">
        <ListRow
          icon={FileText}
          title="Documents"
          detail="PDF, Word, Excel, PowerPoint and EPUB files in folders"
          right={moduleSwitch('Documents', preferences.documentsEnabled === true, (documentsEnabled) =>
            updatePreferences({ documentsEnabled }),
          )}
        />
        {preferences.documentsEnabled ? (
          <>
            <Divider inset={GUTTER} />
            <ListRow icon={FolderOpen} title="Open Documents" onPress={() => router.push('/documents')} />
          </>
        ) : null}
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
                  style={{ borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: surfaces.sunken }}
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
      <ListRow icon={MessageCircle} title="Chat with assistant" onPress={() => router.push('/assistant')} />
      <Divider inset={GUTTER} />
      <ListRow
        icon={SlidersHorizontal}
        title="AI assistant settings"
        detail="Your model, key and prompt cache"
        onPress={() => router.push('/assistant-settings')}
      />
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
