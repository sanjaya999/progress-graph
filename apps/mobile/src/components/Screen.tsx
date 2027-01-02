import type { ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BarFade } from '../features/today/BarFade';
import { useTheme } from '../lib/theme';
import { SPACE } from '../lib/tokens';
import { useBarSpace } from './BottomBar';
import { PageHeader } from './PageHeader';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;

/** A scrolling tab under a large title. It runs on under the floating bar. */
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
  const barSpace = useBarSpace();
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
          contentContainerStyle={{ paddingBottom: barSpace + ABOVE_BAR }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.ink]}
              progressBackgroundColor={colors.sheet}
            />
          }
        >
          <PageHeader title={title} />
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
      <BarFade height={barSpace + ABOVE_BAR} />
    </View>
  );
}
