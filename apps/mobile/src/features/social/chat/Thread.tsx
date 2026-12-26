/** One chat. The list is inverted: newest first, resting at the bottom, never jumping when older ones load. */
import type { SocialPerson } from '@progress-graph/core';
import { router, useFocusEffect } from 'expo-router';
import { ArrowDown, ShieldAlert } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, FlatList, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState, Loading, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics, toast } from '../../../lib/haptics';
import { social, useChat, useChats, useThread } from '../../../lib/social';
import type { Chat, ChatMessage } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { CallBanner, CallButtons } from '../../calls';
import { ChatFace, Count, firstName } from '../Face';
import { Page, PageHeader, SNAP } from '../kit';
import { SecuritySheet } from '../people/SecuritySheet';
import { clockTime } from '../when';
import { typingText } from './ChatList';
import { Composer } from './Composer';
import type { Context } from './Composer';
import { MediaViewer } from './MediaViewer';
import type { Viewing } from './MediaViewer';
import { MessageRow } from './MessageRow';
import type { People, RowActions } from './MessageRow';
import { MessageSheets } from './MessageSheets';
import { stopVoice } from './player';
import { buildRows, firstUnread, newerThan } from './rows';
import type { ThreadRow } from './rows';
import { TypingRow } from './TypingRow';

/** Scrolled up further than this shows the way back down. */
const AWAY = 320;
/** Within this of the bottom, a new message moves into view by itself. */
const AT_NEWEST = 80;
const HIGHLIGHT_MS = 1_400;

const keyOf = (row: ThreadRow) => row.key;

export function ChatScreen({ id }: { id: string }) {
  const chat = useChat(id);
  const { loading } = useChats();
  if (chat) return <Thread key={id} chat={chat} />;
  return (
    <Page>
      <PageHeader title="Chat" />
      {loading ? <Loading /> : <EmptyState text="This chat isn’t here any more" />}
    </Page>
  );
}

function statusLine(chat: Chat): string {
  const typing = typingText(chat);
  if (typing) return typing;
  const [other] = chat.others;
  if (chat.kind === 'dm') return other?.online ? 'Online' : other?.person.username ? `@${other.person.username}` : '';
  const online = chat.others.filter((member) => member.online).length;
  return [`${chat.others.length + 1} members`, online ? `${online} online` : ''].filter(Boolean).join(' · ');
}

/** Keeps one list of people while their names and faces stay the same, so rows do too. */
function usePeopleOf(chat: Chat): People {
  const people = [chat.me, ...chat.others].map((member) => member.person);
  const signature = people.map(({ id, name, avatarUrl }) => `${id} ${name} ${avatarUrl ?? ''}`).join('\n');
  const held = useRef<{ signature: string; map: People } | null>(null);
  if (held.current?.signature !== signature) held.current = { signature, map: new Map(people.map((person) => [person.id, person])) };
  return held.current.map;
}

function Thread({ chat }: { chat: Chat }) {
  const { width } = useWindowDimensions();
  const { messages, loading, hasMore, loadMore } = useThread(chat.id);
  const people = usePeopleOf(chat);
  const isGroup = chat.kind === 'group';
  const partnerId = isGroup ? null : (chat.others[0]?.person.id ?? null);
  const partner = partnerId ? (people.get(partnerId) ?? null) : null;

  // ---- What was unread when the chat opened, read before opening it marks it seen ----
  const [opened] = useState(() => ({ unread: chat.unread, seenSeq: chat.me.seenSeq }));
  const [newest, setNewest] = useState<string | null>(null);
  const newestId = messages[0]?.id ?? null;
  if (newest === null && newestId !== null) setNewest(newestId);
  const unreadFrom = useMemo(() => {
    if (!opened.unread || !newest) return null;
    const start = messages.findIndex((message) => message.id === newest);
    return firstUnread(start > 0 ? messages.slice(start) : messages, opened.unread, opened.seenSeq);
  }, [messages, newest, opened]);

  const isAtNewest = useRef(true);
  useFocusEffect(
    useCallback(() => {
      // First, so coming back to a chat that is scrolled up marks nothing seen.
      social.setAtNewest(isAtNewest.current);
      social.setActiveChat(chat.id);
      return () => {
        social.setActiveChat(null);
        void stopVoice();
      };
    }, [chat.id]),
  );

  // ---- Rows ----
  const known = useRef<ReadonlyMap<string, ThreadRow>>(new Map());
  const rows = useMemo(() => {
    const next = buildRows(messages, { isGroup, partner, unreadFrom, unreadCount: opened.unread }, known.current);
    known.current = new Map(next.map((row) => [row.key, row]));
    return next;
  }, [messages, isGroup, partner, unreadFrom, opened.unread]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // ---- Scrolling ----
  const list = useRef<FlatList<ThreadRow>>(null);
  /** The newest message when the list left the bottom, or null while there. */
  const [leftAt, setLeftAt] = useState<string | null>(null);
  const isAway = useRef(false);
  const onScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const atNewest = nativeEvent.contentOffset.y <= AT_NEWEST;
    if (atNewest !== isAtNewest.current) {
      isAtNewest.current = atNewest;
      social.setAtNewest(atNewest);
    }
    const away = nativeEvent.contentOffset.y > AWAY;
    if (away === isAway.current) return;
    isAway.current = away;
    setLeftAt(away ? (rowsRef.current[0]?.key ?? null) : null);
  }, []);
  const toNewest = useCallback((animated: boolean) => list.current?.scrollToOffset({ offset: 0, animated }), []);
  const onSent = useCallback(() => {
    // Once the new message is in the list.
    requestAnimationFrame(() => toNewest(!isAway.current));
  }, [toNewest]);

  const [highlight, setHighlight] = useState<string | null>(null);
  const [seeking, setSeeking] = useState<string | null>(null);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlight]);
  /** How many rows there were at the last request, to stop when one brings nothing, as without a connection. */
  const asked = useRef(-1);
  // A quoted message may be further back than what is loaded.
  useEffect(() => {
    if (!seeking) {
      asked.current = -1;
      return;
    }
    const index = rows.findIndex((row) => row.key === seeking);
    if (index >= 0) {
      setSeeking(null);
      setHighlight(seeking);
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    } else if (loading) {
      return;
    } else if (hasMore && rows.length !== asked.current) {
      asked.current = rows.length;
      loadMore();
    } else {
      setSeeking(null);
      toast(hasMore ? 'Can’t load that message now' : 'That message is gone');
    }
  }, [seeking, rows, hasMore, loading, loadMore]);
  const onScrollFailed = useCallback(({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
    list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
    setTimeout(() => {
      if (index < rowsRef.current.length) list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    }, 80);
  }, []);

  // ---- Acting on a message ----
  const [pressedId, setPressedId] = useState<string | null>(null);
  const pressed = useMemo(() => (pressedId ? (messages.find((message) => message.id === pressedId) ?? null) : null), [messages, pressedId]);
  const [context, setContext] = useState<Context | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const reply = useCallback((message: ChatMessage) => setContext({ type: 'reply', message }), []);
  const edit = useCallback((message: ChatMessage) => setContext({ type: 'edit', message }), []);
  const release = useCallback(() => setPressedId(null), []);
  const actions = useMemo<RowActions>(
    () => ({
      options: (message) => setPressedId(message.id),
      reply,
      openMedia: (message, media, index) =>
        setViewing({ media, index, title: `${message.mine ? 'You' : firstName(message.sender.name)}, ${clockTime(message.createdAt)}` }),
      react: (message, emoji) => {
        if (message.seq === null) return;
        social.toggleReaction(message.id, emoji).catch((error: unknown) => {
          haptics.error();
          toast(errorMessage(error), { alert: true });
        });
      },
      jumpTo: setSeeking,
      retry: (message) => social.retry(message.id),
    }),
    [reply],
  );

  const renderItem = useCallback(
    ({ item }: { item: ThreadRow }) => (
      <MessageRow row={item} people={people} isGroup={isGroup} width={width} highlighted={item.key === highlight} actions={actions} />
    ),
    [people, isGroup, width, highlight, actions],
  );

  const [height, setHeight] = useState(0);
  const openInfo = () => router.push({ pathname: '/chat/[id]/info', params: { id: chat.id } });

  return (
    <View style={{ flex: 1 }} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      <Page>
        <PageHeader
          title={chat.title}
          detail={statusLine(chat)}
          leading={<ChatFace chat={chat} size={38} />}
          onPress={openInfo}
          pressLabel="chat info"
          right={isClosed(chat) ? undefined : <CallButtons chat={chat} />}
        />
        <CallBanner />
        <View style={{ flex: 1 }}>
          <FlatList
            ref={list}
            inverted
            data={rows}
            keyExtractor={keyOf}
            renderItem={renderItem}
            onScroll={onScroll}
            scrollEventThrottle={64}
            onScrollToIndexFailed={onScrollFailed}
            onEndReached={hasMore ? loadMore : undefined}
            onEndReachedThreshold={1.5}
            // The list's own header counts as its first child, so there always is one.
            ListHeaderComponent={<Below chat={chat} />}
            ListFooterComponent={<Above chat={chat} loading={loading} hasMore={hasMore} />}
            // Not while empty: it would hold on to the footer, and the first messages would open at the oldest one.
            maintainVisibleContentPosition={rows.length ? KEEP_PLACE : undefined}
            initialNumToRender={16}
            maxToRenderPerBatch={8}
            updateCellsBatchingPeriod={30}
            windowSize={9}
            removeClippedSubviews={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
            showsVerticalScrollIndicator={false}
          />
          {leftAt ? <ToNewest count={newerThan(messages, leftAt)} onPress={() => toNewest(true)} /> : null}
        </View>
        {isClosed(chat) ? (
          <Closed reason={chat.closed ?? `You and ${firstName(chat.title)} aren’t friends now`} />
        ) : (
          <Composer chatId={chat.id} height={height} context={context} onContext={setContext} onSent={onSent} />
        )}
      </Page>
      <MessageSheets message={pressed} chat={chat} people={people} onDone={release} onReply={reply} onEdit={edit} />
      <MediaViewer viewing={viewing} onClose={() => setViewing(null)} />
    </View>
  );
}

/** Nothing can be sent. With someone who is no longer a friend, the server sends only their name. */
export const isClosed = (chat: Chat) => chat.closed !== null || (chat.kind === 'dm' && !chat.others[0]?.person.username);

function Closed({ reason }: { reason: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <T variant="label" style={{ textAlign: 'center', paddingHorizontal: SPACE.xxl, paddingTop: SPACE.lg, paddingBottom: insets.bottom + SPACE.lg, borderTopWidth: HAIRLINE, borderTopColor: colors.hairline }}>
      {reason}
    </T>
  );
}

const KEEP_PLACE = { minIndexForVisible: 0, autoscrollToTopThreshold: AT_NEWEST };

/** Under the newest message: a changed security code, and who is typing. */
function Below({ chat }: { chat: Chat }) {
  const { colors } = useTheme();
  const [isOpen, setOpen] = useState(false);
  const changed = chat.others.find((member) => member.keyChanged)?.person ?? null;
  /** Stays while the sheet slides out after accepting. */
  const held = useRef<SocialPerson | null>(null);
  if (changed) held.current = changed;
  const typing = chat.others.filter((member) => member.typing).map((member) => member.person);
  return (
    <View style={{ paddingBottom: SPACE.sm }}>
      {changed ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.code, { borderColor: colors.strong, opacity: pressed ? 0.6 : 1 }]}
        >
          <ShieldAlert size={17} color={colors.ink} />
          <T variant="label" color={colors.ink} style={{ flexShrink: 1 }}>{`${firstName(changed.name)}’s security code changed`}</T>
          <T variant="label" style={{ fontWeight: '700' }} color={colors.ink}>
            Compare
          </T>
        </Pressable>
      ) : null}
      {typing.length ? <TypingRow people={typing} /> : null}
      {held.current ? <SecuritySheet person={held.current} changed={changed !== null} visible={isOpen} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

/** Over the oldest one: a wait for older ones, or where the chat began. */
const Above = memo(function Above({ chat, loading, hasMore }: { chat: Chat; loading: boolean; hasMore: boolean }) {
  if (loading || hasMore) {
    return (
      <View style={{ minHeight: 72 }}>
        <Loading />
      </View>
    );
  }
  const [other] = chat.others;
  return (
    <View style={styles.start}>
      <ChatFace chat={chat} size={88} />
      <T variant="heading" style={{ textAlign: 'center', marginTop: SPACE.sm }}>
        {chat.title}
      </T>
      <T variant="label">{chat.kind === 'dm' ? (other?.person.username ? `@${other.person.username}` : '') : `${chat.others.length + 1} members`}</T>
      <T variant="caption">End-to-end encrypted</T>
    </View>
  );
});

function ToNewest({ count, onPress }: { count: number; onPress: () => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <Appear style={styles.newest}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count ? `${count} new, go to the newest` : 'Go to the newest'}
        hitSlop={6}
        onPress={onPress}
        style={({ pressed }) => [styles.newestButton, { backgroundColor: surfaces.raised, borderColor: colors.strong, opacity: pressed ? 0.7 : 1 }]}
      >
        <ArrowDown size={20} color={colors.ink} />
      </Pressable>
      {count ? (
        <View pointerEvents="none" style={styles.newestCount}>
          <Count value={count} />
        </View>
      ) : null}
    </Appear>
  );
}

function Appear({ style, children }: { style: object; children: ReactNode }) {
  const [scale] = useState(() => new Animated.Value(0.6));
  useEffect(() => {
    Animated.spring(scale, { ...SNAP, toValue: 1 }).start();
  }, [scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  code: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: SPACE.sm, borderWidth: HAIRLINE, borderRadius: RADIUS.pill, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, marginTop: SPACE.md, marginHorizontal: SPACE.lg },
  start: { alignItems: 'center', gap: SPACE.xs, paddingTop: SPACE.xxl * 2, paddingBottom: SPACE.lg, paddingHorizontal: SPACE.xxl },
  newest: { position: 'absolute', right: SPACE.md, bottom: SPACE.md },
  newestButton: { width: 44, height: 44, borderRadius: RADIUS.pill, borderWidth: HAIRLINE, alignItems: 'center', justifyContent: 'center' },
  newestCount: { position: 'absolute', top: -8, left: 0, right: 0, alignItems: 'center' },
});
