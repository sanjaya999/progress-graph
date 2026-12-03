import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../lib/theme';
import { GUTTER, IconButton, Row, T } from './ui';

export function closeModal(): void {
  // A deep link can open a modal with nothing underneath it.
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function ModalScreen({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { surfaces } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: surfaces.sheet }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingTop: 12 }}>
          <IconButton icon={X} label="Close" onPress={closeModal} />
          {action ?? <View />}
        </Row>
        <T variant="title" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingVertical: 16 }}>
          {title}
        </T>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
