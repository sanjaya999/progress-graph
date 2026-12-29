/** Profile and settings, laid out after design/references/airbnb-profile.jpg. */
import { Redirect, router } from 'expo-router';
import {
  Bell,
  Dumbbell,
  FileText,
  FolderOpen,
  Footprints,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Moon,
  Palette,
  Scale,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Utensils,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';

import { ScreenTime } from '../modules/screen-time';
import { ModalScreen } from '../src/components/ModalScreen';
import { Avatar, Divider, GUTTER, IconButton, ListRow, Row, Section, Segmented, T, Toggle } from '../src/components/ui';
import { AppUpdateSection } from '../src/features/AppUpdate';
import { OfflineDataSection } from '../src/features/offline/OfflineDataSection';
import { OnlineImportRows } from '../src/features/offline/OnlineImport';
import { ServerUrlForm } from '../src/features/ServerUrlForm';
import { SocialProfileSection } from '../src/features/social/ProfileSection';
import { api } from '../src/lib/api';
import { inSession, useAuth } from '../src/lib/auth';
import { isPlayStoreBuild } from '../src/lib/distribution';
import { useSocialStatus } from '../src/lib/social';
import { useResource, useToday } from '../src/lib/hooks';
import { usePreferences } from '../src/lib/preferences';
import { useTheme } from '../src/lib/theme';
import { RADIUS } from '../src/lib/tokens';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

export default function Profile() {
  const auth = useAuth();
  const hasMessages = useSocialStatus().state === 'ready';
  const { account, logout } = auth;
  const { colors, surfaces, mode, setMode, materialYou, setMaterialYou } = useTheme();
  const today = useToday();
  const { preferences, updatePreferences, deviceModules, updateDeviceModules } = usePreferences();
  const [showServer, setShowServer] = useState(false);
  const summary = useResource(`profile:${today}`, () => api.widgetSummary(today));

  if (!inSession(auth.status)) return <Redirect href="/login" />;
  const showScreenTime = Platform.OS === 'android' && ScreenTime.available && !isPlayStoreBuild;
  const offline = auth.status === 'offline' ? auth.profile : null;

  return (
    <ModalScreen
      title="Profile"
      action={<IconButton icon={Bell} label="Reminders" size={36} onPress={() => router.push('/reminders')} />}
    >
      <View style={{ paddingHorizontal: GUTTER, paddingTop: GUTTER, paddingBottom: 20, gap: 24 }}>
        <Row style={{ gap: 16 }}>
          <Avatar name={account?.name} uri={account?.avatarUrl} size={72} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <T variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {account?.name ?? 'Your account'}
            </T>
            <T variant="label" numberOfLines={1}>
              {auth.status === 'signedIn' ? (auth.user?.email ?? '') : 'Offline · on this phone only'}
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

      {offline ? (
        <>
          <Divider />
          <OfflineDataSection profile={offline} />
        </>
      ) : null}
      {!offline ? <ListRow icon={Smartphone} title="Sign in on a computer" onPress={() => router.push('/signin')} /> : null}
      <SocialProfileSection />
      <Divider />
      <Section title="Modules & Units">
        <ListRow
          icon={Dumbbell}
          title="Gym Tracker"
          detail="Workouts, strength charts and records"
          right={
            <Toggle
              label="Gym Tracker"
              value={preferences.gymEnabled}
              onChange={(gymEnabled) => updatePreferences({ gymEnabled })}
            />
          }
        />
        <Divider inset={GUTTER} />
        <ListRow
          icon={Utensils}
          title="Nutrition Tracker"
          detail="Food, water and body weight"
          right={
            <Toggle
              label="Nutrition Tracker"
              value={preferences.nutritionEnabled}
              onChange={(nutritionEnabled) => updatePreferences({ nutritionEnabled })}
            />
          }
        />
        {Platform.OS === 'android' ? (
          <>
            <Divider inset={GUTTER} />
            <ListRow
              icon={Footprints}
              title="Walk Tracker"
              detail="GPS routes, daily steps and calories"
              right={
                <Toggle
                  label="Walk Tracker"
                  value={deviceModules.walkEnabled}
                  onChange={(walkEnabled) => updateDeviceModules({ walkEnabled })}
                />
              }
            />
            {showScreenTime ? (
              <>
                <Divider inset={GUTTER} />
                <ListRow
                  icon={Smartphone}
                  title="Screen Time"
                  detail="Usage, habits and a daily limit"
                  right={
                    <Toggle
                      label="Screen Time"
                      value={deviceModules.screenTimeEnabled}
                      onChange={(screenTimeEnabled) => updateDeviceModules({ screenTimeEnabled })}
                    />
                  }
                />
              </>
            ) : null}
          </>
        ) : null}
        <Divider inset={GUTTER} />
        <ListRow
          icon={ShieldCheck}
          title="Vault"
          detail="IDs, vehicles and emergency contacts"
          right={
            <Toggle
              label="Vault"
              value={deviceModules.vaultEnabled}
              onChange={(vaultEnabled) => updateDeviceModules({ vaultEnabled })}
            />
          }
        />
        {offline && Platform.OS !== 'android' ? null : (
          <>
            <Divider inset={GUTTER} />
            <ListRow
              icon={MessageCircle}
              title="Assistant"
              detail="Chat that logs for you"
              right={
                <Toggle
                  label="Assistant"
                  value={deviceModules.assistantEnabled}
                  onChange={(assistantEnabled) => updateDeviceModules({ assistantEnabled })}
                />
              }
            />
          </>
        )}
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
        <T variant="caption" style={{ paddingHorizontal: GUTTER, paddingBottom: 12 }}>
          Modules you turn on get a bottom tab, up to five.
        </T>
      </Section>
      <Divider />

      {offline ? null : (
        <>
          <Section title="Miscellaneous">
            <ListRow
              icon={FileText}
              title="Documents"
              detail="PDF, Word, Excel, PowerPoint and EPUB files in folders"
              right={
                <Toggle
                  label="Documents"
                  value={preferences.documentsEnabled === true}
                  onChange={(documentsEnabled) => updatePreferences({ documentsEnabled })}
                />
              }
            />
            {preferences.documentsEnabled ? (
              <>
                <Divider inset={GUTTER} />
                <ListRow icon={FolderOpen} title="Open Documents" onPress={() => router.push('/documents')} />
              </>
            ) : null}
          </Section>
          <Divider />
        </>
      )}

      <ListRow
        icon={Moon}
        title="Dark mode"
        right={
          <Toggle label="Dark mode" value={mode === 'dark'} onChange={(dark) => setMode(dark ? 'dark' : 'light')} />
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
                <Toggle label="Material You" value={materialYou} onChange={setMaterialYou} />
              </Row>
            }
          />
        </>
      ) : null}
      <Divider inset={GUTTER} />
      <ListRow icon={Bell} title="Reminders" detail="Notifications on this phone" onPress={() => router.push('/reminders')} />
      <Divider inset={GUTTER} />
      <ListRow icon={ShieldCheck} title="Vault" detail="Encrypted on this phone" onPress={() => router.push('/vault')} />
      {offline ? null : (
        <>
          <Divider inset={GUTTER} />
          <ListRow icon={MessageCircle} title="Chat with assistant" onPress={() => router.push('/assistant')} />
          <Divider inset={GUTTER} />
          <ListRow
            icon={SlidersHorizontal}
            title="AI assistant settings"
            detail={Platform.OS === 'android' ? 'Gemma download and model settings' : 'Your model, key and prompt cache'}
            onPress={() => router.push('/assistant-settings')}
          />
          <Divider inset={GUTTER} />
          {offline ? null : <ListRow icon={Server} title="Server URL" onPress={() => setShowServer((value) => !value)} />}
          {showServer ? (
            <View style={{ paddingHorizontal: GUTTER, paddingBottom: 16 }}>
              <ServerUrlForm />
            </View>
          ) : null}
        </>
      )}
      {Platform.OS === 'android' ? (
        <>
          <Divider inset={GUTTER} />
          <ListRow
            icon={Footprints}
            title="Walk"
            detail="Routes, daily steps and Health Connect"
            onPress={() => router.push('/walk')}
          />
          {showScreenTime ? (
            <>
              <Divider inset={GUTTER} />
              <ListRow
                icon={Smartphone}
                title="Screen Time"
                detail="Time in each app, unlocks and a daily limit"
                onPress={() => router.push('/screen-time')}
              />
            </>
          ) : null}
          <Divider inset={GUTTER} />
          <ListRow
            icon={LayoutGrid}
            title="Home Screen Widgets"
            detail="Theme, background and refresh for each widget"
            onPress={() => router.push('/widgets')}
          />
        </>
      ) : null}
      <Divider inset={GUTTER} />
      <AppUpdateSection />
      {offline ? null : (
        <>
          <Divider inset={GUTTER} />
          <OnlineImportRows />
          <Divider inset={GUTTER} />
          <ListRow
            icon={LogOut}
            title="Sign Out"
            onPress={() =>
              Alert.alert(
                'Sign out?',
                hasMessages ? 'You need your recovery code to read old messages again. Reminders stop.' : 'Reminders on this phone stop until you sign in again.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Sign Out', style: 'destructive', onPress: () => logout() },
                ],
              )
            }
          />
        </>
      )}
    </ModalScreen>
  );
}
