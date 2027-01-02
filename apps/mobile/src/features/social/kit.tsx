/** What every social screen shares: the page frame, the way in, and running an action. */
import type { SocialPerson, SocialProfile } from '@progress-graph/core';
import { Redirect, router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeModal } from '../../components/ModalScreen';
import { Button, EmptyState, IconButton, Loading, Row, T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { useSocialStatus } from '../../lib/social';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, SPACE } from '../../lib/tokens';
import { useInTab, useTabBack } from '../../lib/useBarTabs';

/** Critically damped, for small things that appear and move. */
export const SNAP = { stiffness: 420, damping: 2 * Math.sqrt(420), mass: 1, useNativeDriver: true } as const;

export function PageHeader({
  title,
  detail,
  leading,
  right,
  onPress,
  pressLabel,
}: {
  title: string;
  detail?: string;
  /** A face before the title. */
  leading?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  pressLabel?: string;
}) {
  const { colors } = useTheme();
  const inTab = useInTab();
  const tabBack = useTabBack();
  // In the bar there is nothing to go back to.
  const isHome = inTab && !tabBack;
  return (
    <Row
      style={{
        minHeight: 56,
        gap: SPACE.xs,
        paddingLeft: isHome ? GUTTER : SPACE.sm,
        paddingRight: GUTTER - SPACE.xs,
        paddingVertical: SPACE.xs,
        borderBottomWidth: HAIRLINE,
        borderBottomColor: colors.hairline,
      }}
    >
      {isHome ? null : <IconButton icon={ChevronLeft} label="Back" size={44} plain onPress={tabBack ?? closeModal} />}
      <Pressable
        disabled={!onPress}
        onPress={onPress}
        accessibilityRole={onPress ? 'button' : 'header'}
        accessibilityLabel={onPress ? [title, detail, pressLabel].filter(Boolean).join(', ') : title}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, opacity: pressed ? 0.6 : 1 })}
      >
        {leading}
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1} style={{ fontSize: 17, lineHeight: 22 }}>
            {title}
          </T>
          {detail ? (
            <T variant="caption" numberOfLines={1}>
              {detail}
            </T>
          ) : null}
        </View>
      </Pressable>
      {right}
    </Row>
  );
}

export function Page({ children }: { children: ReactNode }) {
  const { surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      {children}
    </View>
  );
}

/** Long enough for storage and keys to open after a cold start. */
const OPENING_MS = 6_000;

/** Draws `children` once messages are ready; before that a wait, the setup screen or the way back. */
export function Ready({ children }: { children: (me: SocialProfile) => ReactNode }) {
  const status = useSocialStatus();
  const { status: auth } = useAuth();
  const [late, setLate] = useState(false);
  const waiting = status.state === 'off' || status.state === 'loading';
  useEffect(() => {
    if (!waiting) return;
    setLate(false);
    const timer = setTimeout(() => setLate(true), OPENING_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  if (status.state === 'ready') return children(status.me);
  if (status.state === 'setup' || status.state === 'locked') return <Redirect href="/social-setup" />;
  if (auth !== 'signedIn' && auth !== 'loading') return <Redirect href="/" />;
  return (
    <Page>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {late ? <EmptyState text="Can’t open messages" action={<Button small variant="secondary" label="Back" onPress={closeModal} />} /> : <Loading />}
      </View>
    </Page>
  );
}

/** Runs one action at a time and says why it failed. `busy` names the one running. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback(async (name: string, task: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(name);
    try {
      await task();
      if (done) toast(done);
      return true;
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
      return false;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(null);
    }
  }, []);
  return { busy, run };
}

export const openChat = (id: string) => router.push({ pathname: '/chat/[id]', params: { id } });
/** People opened from a search are in no list yet, so their profile finds them here. */
const opened = new Map<string, SocialPerson>();
export const openedPerson = (id: string) => opened.get(id) ?? null;
export function openPerson(person: SocialPerson) {
  opened.set(person.id, person);
  router.push({ pathname: '/people/[id]', params: { id: person.id } });
}
export const openCompare = (chatId?: string) => router.push({ pathname: '/compare', params: chatId ? { chat: chatId } : {} });
