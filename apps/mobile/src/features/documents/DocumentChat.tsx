/**
 * A chat about the page or passage open in the document viewer. It sits in a sheet
 * over the viewer, so closing it leaves you on the same page. Each question sends
 * the turns before it, and the first carries the document text.
 */
import { documentAskHistory } from '@progress-graph/core';
import type { AssistantMessage, DocumentAskTurn } from '@progress-graph/core';
import { BotMessageSquare, SquarePen } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { ErrorBanner, IconButton, Row, Sheet, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { DocumentAskSource } from '../../lib/documentAsk';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { Composer, MessageItem, StreamingReply } from '../assistant/ChatParts';

const STARTERS = [
  ['Explain', (subject: string) => `Explain this ${subject}.`],
  ['Summarize', (subject: string) => `Summarize this ${subject}.`],
  ['Simplify', (subject: string) => `Rewrite this ${subject} in simpler language.`],
  ['Key terms', (subject: string) => `Define the important terms in this ${subject}.`],
] as const;

function useDocumentChat(documentId: string, source: DocumentAskSource) {
  const [turns, setTurns] = useState<DocumentAskTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(
    async (question: string, earlier: DocumentAskTurn[]) => {
      if (abort.current) return;
      const controller = new AbortController();
      abort.current = controller;
      setTurns([...earlier, { role: 'user', text: question }]);
      setDraft('');
      setError(null);
      setBusy(true);
      // Streamed text arrives in many small pieces; it is drawn at most once per frame.
      let reply = '';
      let frame: number | null = null;
      let finished = false;
      const history = documentAskHistory(earlier);
      try {
        await api.docs.ask(
          documentId,
          { question, selection: source.passage, context: source.context || undefined, ...(history.length ? { history } : {}) },
          (event) => {
            if (controller.signal.aborted) return;
            if (event.type === 'delta') {
              reply += event.text;
              frame ??= requestAnimationFrame(() => {
                frame = null;
                setDraft(reply);
              });
            } else if (event.type === 'error') setError(event.message);
            else if (event.type === 'done') finished = true;
          },
          controller.signal,
        );
        if (!finished && !controller.signal.aborted) setError('The connection dropped before the reply finished.');
      } catch (failure) {
        if (!controller.signal.aborted) {
          haptics.error();
          setError(errorMessage(failure));
        }
      } finally {
        if (frame !== null) cancelAnimationFrame(frame);
        // A new chat started meanwhile owns the state now.
        if (abort.current === controller) {
          abort.current = null;
          // A stopped or cut-off reply keeps what arrived, so a follow-up can build on it.
          if (reply.trim()) setTurns((current) => [...current, { role: 'assistant', text: reply }]);
          setDraft('');
          setBusy(false);
        }
      }
    },
    [documentId, source.passage, source.context],
  );

  const stop = useCallback(() => {
    abort.current?.abort();
    haptics.tap();
  }, []);

  /** Asks the last question again, dropping whatever reply it got. */
  const retry = useCallback(() => {
    const last = turns.map((turn) => turn.role).lastIndexOf('user');
    if (last !== -1) void ask(turns[last].text, turns.slice(0, last));
  }, [ask, turns]);

  const reset = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setTurns([]);
    setDraft('');
    setError(null);
    setBusy(false);
  }, []);

  return { turns, draft, busy, error, ask, stop, retry, reset };
}

/** Where the question points: the page, then the passage or the document's name. One line, never the raw text. */
function SourcePill({ source }: { source: DocumentAskSource }) {
  const { colors, surfaces } = useTheme();
  const detail = source.passage ? `“${source.passage.replace(/\s+/g, ' ').trim()}”` : source.documentName;
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACE.xs,
        borderRadius: RADIUS.pill,
        backgroundColor: surfaces.sunken,
        paddingHorizontal: SPACE.md,
        paddingVertical: SPACE.xs + 2,
      }}
    >
      <T variant="label" color={colors.ink} style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1}>
        {source.pageLabel ?? 'This page'}
      </T>
      {detail ? (
        <T variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
          {`· ${detail}`}
        </T>
      ) : null}
    </View>
  );
}

function Starters({ subject, onPick }: { subject: string; onPick: (prompt: string) => void }) {
  const { surfaces } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm }}>
      {STARTERS.map(([label, prompt]) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={prompt(subject)}
          onPress={() => onPick(prompt(subject))}
          style={({ pressed }) => ({
            height: CONTROL.buttonSmall,
            justifyContent: 'center',
            paddingHorizontal: SPACE.lg,
            borderRadius: RADIUS.pill,
            backgroundColor: surfaces.sunken,
            transform: [{ scale: pressed ? 0.98 : 1 }],
          })}
        >
          <T variant="strong">{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

export function DocumentChatSheet({
  visible,
  onClose,
  documentId,
  source,
}: {
  visible: boolean;
  onClose: () => void;
  documentId: string;
  source: DocumentAskSource;
}) {
  const { colors } = useTheme();
  const chat = useDocumentChat(documentId, source);
  const [text, setText] = useState('');
  const scroll = useRef<ScrollView>(null);
  // Follows new text only while you are at the bottom, so scrolling up to read is never yanked back.
  const pinned = useRef(true);
  const subject = source.passage ? 'passage' : 'page';
  const messages = useMemo<AssistantMessage[]>(
    () => chat.turns.map((turn, index) => ({ seq: index + 1, role: turn.role, text: turn.text, createdAt: '', actions: [] })),
    [chat.turns],
  );

  const submit = (value = text) => {
    const question = value.trim().slice(0, 2000);
    if (!question || chat.busy) return;
    haptics.tap();
    setText('');
    pinned.current = true;
    void chat.ask(question, chat.turns);
  };

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };

  const empty = messages.length === 0 && !chat.busy;
  return (
    <Sheet
      visible={visible}
      full
      scroll={false}
      title="Ask AI"
      onClose={onClose}
      headerAction={
        empty ? undefined : (
          <IconButton
            icon={SquarePen}
            label="New chat"
            size={CONTROL.buttonSmall}
            onPress={() => {
              haptics.tap();
              chat.reset();
            }}
          />
        )
      }
    >
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScroll={onScroll}
        scrollEventThrottle={32}
        // Not animated: streamed text grows every frame, and an animated scroll per frame stutters.
        onContentSizeChange={() => pinned.current && scroll.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: SPACE.xl, gap: SPACE.xxl }}
      >
        <SourcePill source={source} />
        {empty ? (
          <View style={{ flex: 1, justifyContent: 'flex-end', gap: SPACE.lg }}>
            <View style={{ gap: SPACE.xs }}>
              <Row style={{ gap: SPACE.sm }}>
                <BotMessageSquare size={26} color={colors.ink} />
                <T variant="title">{`Ask about this ${subject}`}</T>
              </Row>
              <T muted>
                {source.passage || source.context
                  ? 'Answers come from the text you’re reading. Follow up as much as you like.'
                  : 'This page has no readable text, so answers may be general.'}
              </T>
            </View>
            <Starters subject={subject} onPick={submit} />
          </View>
        ) : (
          messages.map((message) => <MessageItem key={message.seq} message={message} />)
        )}
        {chat.busy ? <StreamingReply draft={chat.draft} captions={[]} /> : null}
      </ScrollView>
      <ErrorBanner message={chat.error} onRetry={chat.busy || chat.turns.length === 0 ? undefined : chat.retry} />
      <View style={{ paddingTop: SPACE.xs, paddingBottom: SPACE.sm }}>
        <Composer
          value={text}
          onChange={setText}
          onSend={() => submit()}
          onStop={chat.stop}
          streaming={chat.busy}
          locked={false}
          maxLength={2000}
          placeholder={empty ? `Ask about this ${subject}` : 'Ask a follow-up'}
        />
      </View>
    </Sheet>
  );
}
