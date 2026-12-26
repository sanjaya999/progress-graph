import { router } from 'expo-router';
import { Bell, FolderOpen, Footprints, MessageCircle } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyncStatusStrip } from '../features/SyncStatusStrip';
import { useAuth } from '../lib/auth';
import { usePreferences } from '../lib/preferences';
import { useBarTabs } from '../lib/useBarTabs';
import { useTheme } from '../lib/theme';
import { GUTTER } from '../lib/tokens';
import { Avatar, IconButton, Row, T } from './ui';

/**
 * Scrolling tab screen with a large title and the Bell and Avatar shortcuts.
 * `compactTitle` sets a long, dynamic title (the Overview greeting) at heading size so it fits one line.
 * `assistant` shows the Assistant shortcut beside the Bell (on by default, so every tab can open the chat).
 * The Assistant and Documents shortcuts show only while their module is on and has no tab of its own
 * in the bottom bar. Offline mode shows neither.
 */
export function Screen({
  title,
  compactTitle = false,
  assistant = true,
  children,
  refreshing,
  onRefresh,
}: {
  title: string;
  compactTitle?: boolean;
  assistant?: boolean;
  children: ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const { status, account } = useAuth();
  const online = status === 'signedIn';
  const { preferences, deviceModules } = usePreferences();
  const tabs = useBarTabs();
  // Plain padding from the provider's metrics lays out with the right insets on the first frame.
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: surfaces.canvas,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          // Room for the floating sync notice, so it never covers the last row.
          contentContainerStyle={{ paddingBottom: 96 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.ink]}
              progressBackgroundColor={colors.sheet}
            />
          }
        >
          <Row style={{ paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 8, gap: 10 }}>
            <View style={{ flex: 1 }}>
              {/* Both line heights stay under the 44dp Avatar, so the row height matches on every tab. */}
              <T
                variant={compactTitle ? 'heading' : 'title'}
                accessibilityRole="header"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {title}
              </T>
            </View>
            {Platform.OS === 'android' && deviceModules.walkEnabled && !tabs.includes('walk') ? (
              <IconButton icon={Footprints} label="Walk" onPress={() => router.push('/walk')} />
            ) : null}
            {assistant && online && deviceModules.assistantEnabled && !tabs.includes('chat') ? (
              <IconButton icon={MessageCircle} label="Assistant" onPress={() => router.push('/assistant')} />
            ) : null}
            {online && preferences.documentsEnabled && !tabs.includes('files') ? (
              <IconButton icon={FolderOpen} label="Documents" onPress={() => router.push('/documents')} />
            ) : null}
            <IconButton icon={Bell} label="Reminders" onPress={() => router.push('/reminders')} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Profile and settings"
              onPress={() => router.push('/profile')}
              hitSlop={8}
            >
              <Avatar name={account?.name} uri={account?.avatarUrl} />
            </Pressable>
          </Row>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
      <SyncStatusStrip />
    </View>
  );
}
