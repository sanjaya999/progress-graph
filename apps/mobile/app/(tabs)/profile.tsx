import { router } from 'expo-router';
import {
  Bell,
  Database,
  Dumbbell,
  FolderOpen,
  LayoutGrid,
  LogOut,
  MessageCircle,
  Moon,
  Palette,
  Scale,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Utensils,
} from 'lucide-react-native';
import { Alert, Platform, View } from 'react-native';

import { DetailRow } from '../../src/components/DetailRow';
import { Screen } from '../../src/components/Screen';
import { Avatar, Divider, ListRow, Row, Segmented, T, Toggle } from '../../src/components/ui';
import { AppUpdateSection } from '../../src/features/AppUpdate';
import { OfflineDataSection } from '../../src/features/offline/OfflineDataSection';
import { OnlineImportRows } from '../../src/features/offline/OnlineImport';
import { ServerUrlForm } from '../../src/features/ServerUrlForm';
import { useAuth } from '../../src/lib/auth';
import { profileGroups } from '../../src/lib/navTabs';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../src/lib/tokens';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const;

export default function Profile() {
  const auth = useAuth();
  const { account, logout } = auth;
  const { surfaces, mode, setMode, materialYou, setMaterialYou } = useTheme();
  const { preferences, updatePreferences, deviceModules, updateDeviceModules } = usePreferences();
  const offline = auth.status === 'offline' ? auth.profile : null;
  const online = auth.status === 'signedIn';
  const android = Platform.OS === 'android';

  const modules = {
    gym: {
      title: 'Gym',
      icon: Dumbbell,
      path: '/gym',
      enabled: preferences.gymEnabled,
      change: (gymEnabled: boolean) => updatePreferences({ gymEnabled }),
    },
    nutrition: {
      title: 'Nutrition',
      icon: Utensils,
      path: '/nutrition',
      enabled: preferences.nutritionEnabled,
      change: (nutritionEnabled: boolean) => updatePreferences({ nutritionEnabled }),
    },
    phone: {
      title: 'Screen time',
      icon: Smartphone,
      path: '/screen-time',
      enabled: deviceModules.screenTimeEnabled,
      change: (screenTimeEnabled: boolean) => updateDeviceModules({ screenTimeEnabled }),
    },
    vault: {
      title: 'Vault',
      icon: ShieldCheck,
      path: '/vault',
      enabled: deviceModules.vaultEnabled,
      change: (vaultEnabled: boolean) => updateDeviceModules({ vaultEnabled }),
    },
    files: {
      title: 'Documents',
      icon: FolderOpen,
      path: '/documents',
      enabled: preferences.documentsEnabled === true,
      change: (documentsEnabled: boolean) => updatePreferences({ documentsEnabled }),
    },
    chat: {
      title: 'AI chat',
      icon: MessageCircle,
      path: '/assistant',
      enabled: deviceModules.assistantEnabled,
      change: (assistantEnabled: boolean) => updateDeviceModules({ assistantEnabled }),
    },
  } as const;
  const groups = profileGroups({ android, online }).map((group) => ({
    title: group.title,
    modules: group.modules.map((name) => modules[name]),
  }));

  return (
    <Screen title="Profile" shortcuts={false}>
      <Row style={{ gap: SPACE.lg, paddingHorizontal: GUTTER, paddingVertical: SPACE.lg }}>
        <Avatar name={account?.name} uri={account?.avatarUrl} size={56} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <T variant="heading" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {account?.name ?? 'Your account'}
          </T>
          <T variant="label" numberOfLines={1}>
            {auth.status === 'signedIn' ? (auth.user?.email ?? '') : 'Offline · on this phone only'}
          </T>
        </View>
      </Row>
      <Divider />
      {groups.map((group) => {
        const enabled = group.modules.filter((item) => item.enabled);
        if (!enabled.length) return null;
        return (
          <View key={group.title}>
            <T variant="label" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg }}>
              {group.title}
            </T>
            {enabled.map((item) => (
              <ListRow key={item.path} icon={item.icon} title={item.title} onPress={() => router.navigate(item.path)} />
            ))}
            {group.modules.includes(modules.chat) ? (
              <ListRow icon={Settings} title="Assistant settings" onPress={() => router.push('/assistant-settings')} />
            ) : null}
          </View>
        );
      })}
      <DetailRow icon={SlidersHorizontal} title="Manage modules">
        {groups.flatMap((group) => group.modules).map((item) => (
          <ListRow
            key={item.path}
            icon={item.icon}
            title={item.title}
            right={<Toggle label={item.title} value={item.enabled} onChange={item.change} />}
          />
        ))}
        <Divider />
        <ListRow
          icon={Scale}
          title="Weight unit"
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
      </DetailRow>
      <Divider />
      <DetailRow icon={Palette} title="Appearance">
        <ListRow
          icon={Moon}
          title="Dark mode"
          right={
            <Toggle label="Dark mode" value={mode === 'dark'} onChange={(dark) => setMode(dark ? 'dark' : 'light')} />
          }
        />
        {android ? (
          <ListRow
            icon={Palette}
            title="Material You"
            detail="Match your wallpaper"
            right={
              <Row style={{ gap: 10 }}>
                <View style={{ borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: surfaces.sunken }}>
                  <T variant="caption" style={{ fontWeight: '600' }}>Experimental</T>
                </View>
                <Toggle label="Material You" value={materialYou} onChange={setMaterialYou} />
              </Row>
            }
          />
        ) : null}
      </DetailRow>
      <ListRow icon={Bell} title="Reminders" onPress={() => router.push('/reminders')} />
      {android ? <ListRow icon={LayoutGrid} title="Widgets" onPress={() => router.push('/widgets')} /> : null}
      <DetailRow icon={Database} title="Data & backup">
        {offline ? <OfflineDataSection profile={offline} /> : <OnlineImportRows />}
      </DetailRow>
      <DetailRow icon={Settings} title="App settings">
        <AppUpdateSection />
        {online ? (
          <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg }}>
            <ServerUrlForm />
          </View>
        ) : null}
      </DetailRow>
      {online ? (
        <ListRow
          icon={LogOut}
          title="Sign out"
          onPress={() =>
            Alert.alert('Sign out?', 'Reminders on this phone stop until you sign in again.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => logout() },
            ])
          }
        />
      ) : null}
    </Screen>
  );
}
