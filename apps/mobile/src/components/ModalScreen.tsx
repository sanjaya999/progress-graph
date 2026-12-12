import { router, useNavigation } from 'expo-router';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Drawer, useDrawerMotion } from './ui';

export function closeModal(): void {
  // A deep link can open a modal with nothing underneath it.
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * A routed screen drawn as a full `Sheet` over the screen beneath. Register it with
 * `presentation: 'transparentModal'` and `animation: 'none'`; the drawer animates itself.
 * It is a plain view, not an RN `Modal`, so routes pushed from it stack above it.
 */
export function ModalScreen({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const motion = useDrawerMotion(true);
  const { dismiss, isClosed } = motion;

  // Every way out (close button, backdrop, Android back, redirects) removes the route; slide out first.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (isClosed()) return;
        event.preventDefault();
        dismiss(() => navigation.dispatch(event.data.action));
      }),
    [navigation, dismiss, isClosed],
  );

  if (!motion.rendered) return null;

  return (
    <Drawer motion={motion} title={title} headerAction={action} onClose={closeModal} full>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
      >
        {children}
      </ScrollView>
    </Drawer>
  );
}
