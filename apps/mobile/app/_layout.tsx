import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import type { Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

import { Loading } from '../src/components/ui';
import { CallHost } from '../src/features/calls';
import { LinkPrompt } from '../src/features/social/LinkPrompt';
import { useDocumentShare } from '../src/features/documents/useDocumentShare';
import { OfflineTransferOffer } from '../src/features/offline/OnlineImport';
import { syncAutoGoals } from '../src/features/syncAutoGoals';
import { AuthProvider, inSession, useAuth } from '../src/lib/auth';
import { useToday } from '../src/lib/hooks';
import { syncReminders } from '../src/lib/notifications';
import { useCheckForOtaUpdates } from '../src/lib/ota';
import { outbox, subscribeInvalidation } from '../src/lib/sync';
import { PreferencesProvider } from '../src/lib/preferences';
import { social } from '../src/lib/social';
import { useSocialEngine } from '../src/lib/social/hooks';
import { chatLink } from '../src/lib/social/notice';
import { ThemeProvider, useTheme } from '../src/lib/theme';
import { BarProvider } from '../src/lib/useBarTabs';
import { useWelcome } from '../src/lib/welcome/session';
import { refreshWidgets } from '../src/widgets/refreshWidgets';

/** Only loaded for a new account, and from Profile. */
const Welcome = lazy(() => import('../src/features/welcome/Welcome'));

const RESYNC_INTERVAL_MS = 5 * 60 * 1000;

/** `ModalScreen` routes draw their own backdrop and slide over the screen beneath. */
const DRAWER_ROUTE = {
  presentation: 'transparentModal',
  animation: 'none',
  contentStyle: { backgroundColor: 'transparent' },
} as const;

/** Opens the screen a tapped reminder or message refers to, including from a cold start. */
function useReminderLinks(ready: boolean) {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !response) return;
    const key = `${response.notification.request.identifier}:${response.notification.date}`;
    const url = response.notification.request.content.data?.url;
    if (handled.current === key) return;
    handled.current = key;
    if (url === '/device-link') void social.pendingLinks().catch(() => undefined);
    const chat = chatLink(url);
    if (chat) router.navigate(chat as Href);
    else if (url === '/' || url === '/nutrition') router.navigate(url);
  }, [ready, response]);
}

/** Sends queued changes and picks up reminder and data changes made elsewhere when the app comes back. */
function useForegroundSync(accountId: string | undefined) {
  const lastSync = useRef(0);
  const today = useToday();
  useEffect(() => {
    if (!accountId) return;
    const unsubscribe = subscribeInvalidation((ops) => {
      if (ops.some((op) => /^(workout|weight|nutrition|water)\./.test(op.kind))) void syncAutoGoals();
    });
    void syncAutoGoals();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void outbox.drain();
      void syncAutoGoals();
      refreshWidgets();
      if (Date.now() - lastSync.current < RESYNC_INTERVAL_MS) return;
      lastSync.current = Date.now();
      syncReminders().catch(() => {});
    });
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [accountId, today]);
}

function Navigator() {
  const { status, account } = useAuth();
  const { colors, surfaces, mode } = useTheme();
  const signedIn = inSession(status);
  const welcome = useWelcome();
  // Shared files and tapped notifications wait until the walkthrough is over.
  useDocumentShare(welcome !== null);
  useReminderLinks(signedIn && !welcome);
  useForegroundSync(account?.id);
  useSocialEngine();

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas }}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} backgroundColor="transparent" translucent />
      {status === 'loading' ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Loading />
        </View>
      ) : (
        // Nothing under the walkthrough is read out.
        <View style={{ flex: 1 }} importantForAccessibility={welcome ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={welcome !== null}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: surfaces.canvas },
              navigationBarColor: welcome && !welcome.isLeaving ? (welcome.ground ?? colors.stage) : colors.canvas,
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
            <Stack.Screen name="reminders" options={DRAWER_ROUTE} />
            <Stack.Screen name="profile" options={DRAWER_ROUTE} />
            <Stack.Screen name="signin" options={DRAWER_ROUTE} />
            <Stack.Screen name="widgets" options={DRAWER_ROUTE} />
            <Stack.Screen name="screen-time" options={DRAWER_ROUTE} />
            <Stack.Screen name="walk/index" options={DRAWER_ROUTE} />
            <Stack.Screen name="walk/record" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="walk/offline-maps" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="walk/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="vault" options={DRAWER_ROUTE} />
            <Stack.Screen
              name="vault-photo"
              options={{ animation: 'none', contentStyle: { backgroundColor: '#000000' }, navigationBarColor: '#000000' }}
            />
            <Stack.Screen name="training" options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="collection/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="assistant/index" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="assistant/history" options={DRAWER_ROUTE} />
            <Stack.Screen name="assistant-settings" options={DRAWER_ROUTE} />
            <Stack.Screen name="documents/index" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="documents/[id]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="social-setup" options={DRAWER_ROUTE} />
            <Stack.Screen name="people/index" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="people/me" options={DRAWER_ROUTE} />
            <Stack.Screen name="people/[id]" options={DRAWER_ROUTE} />
            <Stack.Screen name="chats" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="chat/new" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="chat/[id]/index" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="chat/[id]/info" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="compare" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="leaderboard" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="auth/callback" options={{ animation: 'none' }} />
          </Stack>
        </View>
      )}
      {welcome && signedIn ? (
        <Suspense fallback={<View style={[StyleSheet.absoluteFill, { backgroundColor: colors.stage }]} />}>
          <Welcome welcome={welcome} hasAccount={status === 'signedIn'} />
        </Suspense>
      ) : null}
      {status === 'signedIn' ? <CallHost /> : null}
      {status === "signedIn" && account && !welcome ? <LinkPrompt key={account.id} user={account.id} /> : null}
      {/* Data moved from offline mode is offered to the account signed in next. */}
      {status === 'signedIn' && account && !welcome ? <OfflineTransferOffer key={account.id} /> : null}
    </View>
  );
}

/** Isolates `Updates.useUpdates()` transitions so OTA checks never re-render the root navigator tree. */
function OtaUpdateChecker() {
  useCheckForOtaUpdates();
  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <OtaUpdateChecker />
      <ThemeProvider>
        <AuthProvider>
          <PreferencesProvider>
            <BarProvider>
              <Navigator />
            </BarProvider>
          </PreferencesProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
