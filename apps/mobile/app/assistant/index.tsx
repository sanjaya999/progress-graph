/** Chat with the assistant: streamed replies, read captions and confirmation cards for proposed changes. */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, MessagesSquare, SquarePen } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, ErrorBanner, IconButton, Loading, Row, T } from '../../src/components/ui';
import {
  Composer,
  ConfirmationCard,
  MessageItem,
  StreamingReply,
  Suggestions,
} from '../../src/features/assistant/ChatParts';
import { useAssistantChat } from '../../src/features/assistant/useAssistantChat';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { haptics } from '../../src/lib/haptics';
import { useResource } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, SPACE } from '../../src/lib/tokens';

export default function AssistantScreen() {
  const { status } = useAuth();
  // `at` marks each pick from history, so opening a chat (or a new one) always remounts the conversation.
  const { id, at } = useLocalSearchParams<{ id?: string; at?: string }>();
  const [session, setSession] = useState({ key: 0, id });
  useEffect(() => {
    if (at) setSession((current) => ({ key: current.key + 1, id }));
  }, [id, at]);
  const settings = useResource('assistant-settings', () => api.assistant.settings());

  if (status !== 'signedIn') return <Redirect href="/login" />;

  const configured = settings.data?.settings.configured;
  return (
    <Shell
      onNewChat={() => {
        haptics.tap();
        setSession((current) => ({ key: current.key + 1, id: undefined }));
      }}
    >
      {configured === undefined ? (
        settings.error ? <ErrorBanner message={settings.error} onRetry={settings.reload} /> : <Loading />
      ) : configured ? (
        <Conversation key={session.key} initialId={session.id} />
      ) : (
        <ConnectModel />
      )}
    </Shell>
  );
}

function Shell({ children, onNewChat }: { children: ReactNode; onNewChat: () => void }) {
  const { surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      <Row style={{ paddingHorizontal: GUTTER - 4, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
        <IconButton icon={ChevronLeft} label="Back" plain onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <T variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
          Assistant
        </T>
        <IconButton icon={MessagesSquare} label="Chat history" onPress={() => router.push('/assistant/history')} />
        <IconButton icon={SquarePen} label="New chat" onPress={onNewChat} />
      </Row>
      {children}
    </View>
  );
}

function ConnectModel() {
  return (
    <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: GUTTER, gap: SPACE.lg }}>
      <T variant="title">Connect a model</T>
      <T muted>
        The assistant reads your goals, check-ins, nutrition, gym and weight, and proposes changes you confirm. Bring
        any OpenAI-compatible provider and your own API key.
      </T>
      <Button label="Connect a model" onPress={() => router.push('/assistant-settings')} />
    </View>
  );
}

function Conversation({ initialId }: { initialId?: string }) {
  const insets = useSafeAreaInsets();
  const { state, loading, send, resolve } = useAssistantChat(initialId);
  const [text, setText] = useState('');
  const scroll = useRef<ScrollView>(null);
  const waiting = state.pending.length > 0;

  const submit = (value = text) => {
    const message = value.trim();
    if (!message || state.busy || waiting) return;
    haptics.tap();
    setText('');
    void send(message);
  };

  if (loading) return <Loading />;
  const empty = state.messages.length === 0 && !state.busy;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, paddingVertical: SPACE.lg, gap: SPACE.xl }}
      >
        {empty ? (
          <View style={{ flex: 1, justifyContent: 'center', gap: SPACE.xl }}>
            <View style={{ gap: SPACE.sm }}>
              <T variant="title" style={{ textAlign: 'center' }}>
                Ask about your progress
              </T>
              <T muted style={{ textAlign: 'center' }}>
                It can read your data and suggest changes. Nothing is saved until you confirm.
              </T>
            </View>
            <Suggestions onPick={submit} />
          </View>
        ) : (
          state.messages.map((message) => <MessageItem key={message.seq} message={message} />)
        )}
        {state.busy && !waiting ? <StreamingReply draft={state.draft} captions={state.activity} /> : null}
        {waiting ? (
          <ConfirmationCard
            key={state.pending.map((action) => action.toolCallId).join()}
            actions={state.pending}
            busy={state.busy}
            onResolve={(decisions) => void resolve(decisions)}
          />
        ) : null}
      </ScrollView>
      <ErrorBanner message={state.error} />
      <View style={{ paddingTop: SPACE.sm, paddingBottom: insets.bottom + SPACE.sm }}>
        <Composer
          value={text}
          onChange={setText}
          onSend={() => submit()}
          disabled={state.busy || waiting}
          placeholder={waiting ? 'Confirm or cancel the changes above' : 'Message'}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
