import { router } from 'expo-router';
import { Bell } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SyncStatusStrip } from '../features/SyncStatusStrip';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { GUTTER } from '../lib/tokens';
import { Avatar, IconButton, Row, T } from './ui';

/** Scrolling tab screen with a large title and the Bell and Avatar shortcuts. */
export function Screen({
  title,
  children,
  refreshing,
  onRefresh,
}: {
  title: string;
  children: ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const { user } = useAuth();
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
    </View>
  );
}
