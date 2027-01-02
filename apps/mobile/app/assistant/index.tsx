/** Chat with the assistant: streamed replies, read captions and confirmation cards for proposed changes. */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, MessagesSquare, Settings, SquarePen } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ASSISTANT_MAX_IMAGES } from '@progress-graph/core';
import { Alert, KeyboardAvoidingView, ScrollView, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, ErrorBanner, IconButton, Loading, Row, T, Toggle } from '../../src/components/ui';
import {
  Composer,
  ConfirmationCard,
  MessageItem,
  PhotoSourceSheet,
  StreamingReply,
  Suggestions,
} from '../../src/features/assistant/ChatParts';
import { pickPhotos, PhotoError } from '../../src/features/assistant/photos';
import type { ChatPhoto, PhotoSource } from '../../src/features/assistant/photos';
import { useLocalModel } from '../../src/features/assistant/localModel';
import { useLocalChat } from '../../src/features/assistant/useLocalChat';
import { useAssistantChat } from '../../src/features/assistant/useAssistantChat';
import { api } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { haptics } from '../../src/lib/haptics';
import { useResource } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { useInTab, useTabBack } from '../../src/lib/useBarTabs';
import { GUTTER, SPACE } from '../../src/lib/tokens';

export default function AssistantScreen() {
  const { status, account } = useAuth();
  const model = useLocalModel();
  const [key, reset] = useState(0);
  if (status !== 'signedIn' && status !== 'offline') return <Redirect href="/login" />;
  if (model?.local || status === 'offline') {
    const ready = !!model?.installed && !!model.local;
    return (
      <Shell local model={ready ? 'Gemma 4 E2B · On device' : 'On device'} onNewChat={() => reset((n) => n + 1)}>
        {ready ? <LocalConversation key={String(account?.id ?? status) + ':' + key} /> : (
          <View style={{ padding: GUTTER, gap: SPACE.md }}>
            <T>Download Gemma and enable local chat in AI assistant settings.</T>
            <Button label="AI assistant settings" onPress={() => router.push('/assistant-settings')} />
          </View>
        )}
      </Shell>
    );
  }
  return <ApiAssistant />;
}

function ApiAssistant() {
  // `at` marks each pick from history, so opening a chat (or a new one) always remounts the conversation.
  const { id, at } = useLocalSearchParams<{ id?: string; at?: string }>();
  const [session, setSession] = useState({ key: 0, id });
  useEffect(() => {
    if (at) setSession((current) => ({ key: current.key + 1, id }));
  }, [id, at]);
  const settings = useResource('assistant-settings', () => api.assistant.settings());

  const configured = settings.data?.settings.configured;
  return (
    <Shell
      model={settings.data?.settings.model ?? null}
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

function Shell({ children, model, onNewChat, local = false }: { local?: boolean; children: ReactNode; model: string | null; onNewChat: () => void }) {
  const { surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const inTab = useInTab();
  const tabBack = useTabBack();
  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      <Row style={{ paddingHorizontal: GUTTER - 4, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
        {inTab && !tabBack ? null : (
          <IconButton icon={ChevronLeft} label="Back" plain onPress={tabBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
        )}
        <View style={{ flex: 1 }}>
          <T variant="strong" accessibilityRole="header" style={{ fontSize: 17 }}>
            Assistant
          </T>
          {model ? (
            <T variant="caption" numberOfLines={1}>
              {model}
            </T>
          ) : null}
        </View>
        <IconButton icon={Settings} label="AI assistant settings" onPress={() => router.push('/assistant-settings')} />
        {!local ? <IconButton icon={MessagesSquare} label="Chat history" onPress={() => router.push('/assistant/history')} /> : null}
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
  const chat = useAssistantChat(initialId);
  return <ChatBody chat={chat} />;
}

function LocalConversation() {
  const [progress, setProgress] = useState(false);
  const chat = useLocalChat(progress);
  return <ChatBody chat={chat} local={{ progress, setProgress }} />;
}

function ChatBody({ chat, local }: {
  chat: ReturnType<typeof useAssistantChat>;
  local?: { progress: boolean; setProgress: (enabled: boolean) => void };
}) {
  const insets = useSafeAreaInsets();
  // The tab bar sits under the composer and already clears the gesture area.
  const bottom = useInTab() ? 0 : insets.bottom;
  const { state, loading, send, resolve, stop } = chat;
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<ChatPhoto[]>([]);
  const [choosing, setChoosing] = useState(false);
  const scroll = useRef<ScrollView>(null);
  // Follows new text only while you are at the bottom, so scrolling up to read is never yanked back.
  const pinned = useRef(true);
  const waiting = state.pending.length > 0;

  const photoLimit = local ? 1 : ASSISTANT_MAX_IMAGES;
  const submit = (value = text) => {
    const message = value.trim();
    if ((!message && photos.length === 0) || state.busy || waiting) return;
    const sentPhotos = photos;
    haptics.tap();
    setText('');
    setPhotos([]);
    pinned.current = true;
    void send(message, sentPhotos).then((id) => {
      if (!id) {
        setText((current) => current || message);
        setPhotos((current) => (current.length > 0 ? current : sentPhotos));
      }
    });
  };

  const addPhotos = async (source: PhotoSource) => {
    try {
      const picked = await pickPhotos(source, photoLimit - photos.length);
      if (picked.length === 0) return;
      haptics.tap();
      setPhotos((current) => [...current, ...picked].slice(0, photoLimit));
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t add the photo', error instanceof PhotoError ? error.message : 'Try again.');
    }
  };

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };

  if (loading) return <Loading />;
  const empty = state.messages.length === 0 && !state.busy;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScroll={onScroll}
        scrollEventThrottle={32}
        // Not animated: streamed text grows every frame, and an animated scroll per frame stutters.
        onContentSizeChange={() => pinned.current && scroll.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: SPACE.xl, gap: SPACE.xxl }}
      >
        {empty ? (
          <View style={{ flex: 1, justifyContent: 'flex-end', gap: SPACE.xxl }}>
            <View style={{ flex: 1, justifyContent: 'center', gap: SPACE.sm }}>
              <T variant="title" style={{ textAlign: 'center' }}>
                What can I help with?
              </T>
              <T muted style={{ textAlign: 'center' }}>
                {local ? 'This chat stays on your phone until closed. Attach one photo or include today’s summary. For saved history and actions, switch to API chat.' : 'I can read your data and suggest changes. Nothing is saved until you confirm.'}
              </T>
            </View>
            {local ? null : <Suggestions onPick={submit} />}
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
      {local ? (
        <Row style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.xs, justifyContent: 'space-between' }}>
          <T variant="caption">Include today’s progress</T>
          <Toggle label="Include today’s progress" value={local.progress} onChange={local.setProgress} />
        </Row>
      ) : null}
      <View style={{ paddingTop: SPACE.xs, paddingBottom: bottom + SPACE.sm }}>
        <Composer
          value={text}
          onChange={setText}
          onSend={() => submit()}
          onStop={stop}
          photos={photos}
          onAddPhoto={photos.length >= photoLimit ? undefined : () => {
            haptics.tap();
            setChoosing(true);
          }}
          onRemovePhoto={(index) => {
            haptics.select();
            setPhotos((current) => current.filter((_, at) => at !== index));
          }}
          streaming={state.busy && !waiting}
          locked={waiting}
          placeholder={waiting ? 'Confirm or cancel the changes above' : photos.length ? 'Add a note' : 'Message'}
        />
      </View>
      <PhotoSourceSheet visible={choosing} onClose={() => setChoosing(false)} onPick={(source) => void addPhotos(source)} />
    </KeyboardAvoidingView>
  );
}
