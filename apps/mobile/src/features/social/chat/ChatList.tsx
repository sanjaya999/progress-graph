/** Every chat, newest first. */
import type { SocialProfile } from '@progress-graph/core';
import { router } from 'expo-router';
import { BellOff, SquarePen, UserPlus } from 'lucide-react-native';
import { memo, useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../../components/BottomBar';
import { Button, EmptyState, ErrorBanner, IconButton, Loading, Row, T } from '../../../components/ui';
import { useChats, usePeople } from '../../../lib/social';
import type { Chat } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { useInTab } from '../../../lib/useBarTabs';
import { BarFade } from '../../today/BarFade';
import { ChatFace, Count, firstName } from '../Face';
import { openChat, openCompare, Page, PageHeader } from '../kit';
import { shareUsername } from '../people/invite';
import { listTime } from '../when';

const keyOf = (chat: Chat) => chat.id;
const renderChat = ({ item }: { item: Chat }) => <ChatRow chat={item} />;

export function ChatList({ me }: { me: SocialProfile }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const inTab = useInTab();
  const barSpace = useBarSpace();
  const { chats, loading, error, refresh } = useChats();
  const { friends } = usePeople();
  const [refreshing, setRefreshing] = useState(false);
  const pull = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  return (
    <Page>
      <PageHeader
        title="Chats"
        right={
          <Row style={{ gap: SPACE.sm }}>
            <Button small variant="secondary" label="Compare" onPress={() => openCompare()} />
            {friends.length ? (
              <IconButton icon={SquarePen} label="New group" onPress={() => router.push('/chat/new')} />
            ) : null}
            <IconButton icon={UserPlus} label="People" onPress={() => router.push('/people')} />
          </Row>
        }
      />
      <ErrorBanner message={error} onRetry={() => void refresh()} />
      <FlatList
        data={chats}
        keyExtractor={keyOf}
        renderItem={renderChat}
        initialNumToRender={12}
        windowSize={9}
        contentContainerStyle={{ paddingVertical: SPACE.xs, paddingBottom: (inTab ? barSpace + SPACE.sm : insets.bottom) + SPACE.xxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : error ? null : friends.length ? (
            <EmptyState text="No chats yet" action={<Button small label="Message a friend" onPress={() => router.push('/people')} />} />
          ) : (
            <EmptyState
              text="No friends yet"
              action={
                <Row style={{ gap: SPACE.sm }}>
                  <Button small label="Add friends" onPress={() => router.push('/people')} />
                  <Button small variant="secondary" label="Share my username" onPress={() => void shareUsername(me.username).catch(() => {})} />
                </Row>
              }
            />
          )
        }
      />
      {inTab ? <BarFade height={barSpace + SPACE.xxl + SPACE.sm} /> : null}
    </Page>
  );
}

/** "Asha is typing", or null. */
export function typingText(chat: Chat): string | null {
  const typing = chat.others.filter((member) => member.typing);
  if (!typing.length) return null;
  if (chat.kind === 'dm') return 'Typing…';
  return typing.length === 1 ? `${firstName(typing[0].person.name)} is typing…` : `${typing.length} are typing…`;
}

const ChatRow = memo(function ChatRow({ chat }: { chat: Chat }) {
  const { colors } = useTheme();
  const typing = typingText(chat);
  const unread = chat.unread > 0;
  const time = listTime(chat.lastAt);
  const second = typing ?? (chat.call ? (chat.call.video ? 'Video call now' : 'Call now') : chat.preview);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[chat.title, unread ? `${chat.unread} unread` : '', second, time, chat.muted ? 'muted' : ''].filter(Boolean).join(', ')}
      android_ripple={{ color: colors.hairline }}
      onPress={() => openChat(chat.id)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.sm + 2 }}
    >
      <ChatFace chat={chat} size={54} />
      <View style={{ flex: 1, gap: 1 }}>
        <Row style={{ gap: SPACE.sm }}>
          <Row style={{ flex: 1, gap: SPACE.xs }}>
            <T numberOfLines={1} style={{ fontSize: 16, lineHeight: 22, fontWeight: unread ? '700' : '600', flexShrink: 1 }}>
              {chat.title}
            </T>
            {chat.muted ? <BellOff size={13} color={colors.ink3} /> : null}
          </Row>
          <T variant="caption" color={unread && !chat.muted ? colors.ink : undefined}>
            {time}
          </T>
        </Row>
        <Row style={{ gap: SPACE.sm, minHeight: 21 }}>
          <T
            numberOfLines={1}
            color={typing || (unread && !chat.muted) ? colors.ink : colors.ink2}
            style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: unread && !chat.muted ? '600' : '400' }}
          >
            {second}
          </T>
          <Count value={chat.unread} quiet={chat.muted} />
        </Row>
      </View>
    </Pressable>
  );
});
