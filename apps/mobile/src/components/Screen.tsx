import { router } from 'expo-router';
import { Bell } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SyncStatusStrip } from '../features/SyncStatusStrip';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { GUTTER } from '../lib/tokens';
import { Avatar, IconButton, Row, T } from './ui';

/** Scrolling tab screen with a large title and the Bell and Avatar shortcuts. */
export function Screen({
  title,
  accessory,
  children,
  refreshing,
  onRefresh,
}: {
  title: string;
  /** Sits above the title, such as the date picker pill. */
  accessory?: ReactNode;
  children: ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const { user } = useAuth();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: surfaces.canvas }}>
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
              {accessory}
              <T variant="title" accessibilityRole="header" numberOfLines={1}>
                {title}
              </T>
            </View>
            <IconButton icon={Bell} label="Reminders" onPress={() => router.push('/reminders')} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Profile and settings"
              onPress={() => router.push('/profile')}
              hitSlop={8}
            >
              <Avatar name={user?.name} uri={user?.avatarUrl} />
            </Pressable>
          </Row>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
      <SyncStatusStrip />
    </SafeAreaView>
  );
}
