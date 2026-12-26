/**
 * The way in to friends, messages and Compare: faces at the top of Overview. My own comes first and
 * adds people; each friend's opens their chat; "All" opens every chat.
 */
import type { SocialPerson } from '@progress-graph/core';
import { router } from 'expo-router';
import { ChevronRight, Plus, X } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, IconButton, Row, T } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { social, useChats, usePeople, useSocialBadge, useSocialStatus } from '../../lib/social';
import type { Chat } from '../../lib/social';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { useAccountValue } from '../../lib/useAccountValue';
import { Badged, ChatFace, Face, firstName } from './Face';
import { openChat, useAction } from './kit';

const FACE = 58;
const CELL = 68;
const MAX_FACES = 20;

const asFlag = (raw: unknown) => (raw === true ? true : null);

export function FacesRow() {
  const status = useSocialStatus();
  if (status.state === 'setup') return <Invitation person={{ name: status.suggested.name, avatarUrl: status.suggested.avatarUrl }} />;
  if (status.state === 'locked') return <LockedRow />;
  if (status.state !== 'ready') return null;
  return <Faces me={status.me} />;
}

interface FaceItem {
  key: string;
  label: string;
  unread: number;
  muted: boolean;
  /** Read by TalkBack after the name. */
  note: string;
  chat: Chat | null;
  person: SocialPerson | null;
}

/** Unread chats first, then the most recent, then friends without a chat. */
function facesOf(chats: readonly Chat[], friends: readonly SocialPerson[]): FaceItem[] {
  const talking = new Set(chats.flatMap((chat) => (chat.kind === 'dm' ? chat.others.map((member) => member.person.id) : [])));
  const waiting = (chat: Chat) => (chat.unread > 0 && !chat.muted ? 0 : 1);
  return [
    ...[...chats]
      .sort((a, b) => waiting(a) - waiting(b))
      .map((chat): FaceItem => ({
        key: chat.id,
        label: chat.kind === 'dm' ? firstName(chat.title) : chat.title,
        unread: chat.unread,
        muted: chat.muted,
        note: [chat.unread ? `${chat.unread} unread` : '', chat.kind === 'dm' && chat.others[0]?.online ? 'online' : ''].filter(Boolean).join(', '),
        chat,
        person: null,
      })),
    ...friends
      .filter((person) => !talking.has(person.id))
      .map((person): FaceItem => ({ key: person.id, label: firstName(person.name), unread: 0, muted: false, note: '', chat: null, person })),
  ].slice(0, MAX_FACES);
}

function Faces({ me }: { me: SocialPerson }) {
  const { colors, surfaces } = useTheme();
  const { chats } = useChats();
  const { friends, incoming } = usePeople();
  const badge = useSocialBadge();
  const items = useMemo(() => facesOf(chats, friends), [chats, friends]);
  return (
    <Row>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingLeft: GUTTER - (CELL - FACE) / 2, paddingRight: SPACE.sm, paddingTop: SPACE.sm, paddingBottom: SPACE.xs }}
      >
        <Cell label={incoming.length ? 'Requests' : 'Add'} spoken={`Add friends${incoming.length ? `, ${incoming.length} waiting` : ''}`} onPress={() => router.push('/people')}>
          <Badged value={incoming.length}>
            <Avatar name={me.name} uri={me.avatarUrl} size={FACE} />
          </Badged>
          <View style={[styles.plus, { backgroundColor: surfaces.primary, borderColor: surfaces.canvas }]}>
            <Plus size={13} color={colors.onPrimary} strokeWidth={3} />
          </View>
        </Cell>
        {items.map((item) => (
          <FriendCell key={item.key} item={item} />
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={badge ? `All chats, ${badge} unread` : 'All chats'}
        onPress={() => {
          haptics.tap();
          router.push('/chats');
        }}
        hitSlop={8}
        style={({ pressed }) => [styles.all, { opacity: pressed ? 0.5 : 1 }]}
      >
        <T variant="label" color={colors.ink}>
          All
        </T>
        <ChevronRight size={16} color={colors.ink2} />
      </Pressable>
    </Row>
  );
}

const FriendCell = memo(function FriendCell({ item }: { item: FaceItem }) {
  const { run } = useAction();
  const open = () => {
    if (item.chat) return openChat(item.chat.id);
    const { person } = item;
    if (person) void run('open', async () => openChat(await social.openDirect(person.id)));
  };
  return (
    <Cell label={item.label} strong={item.unread > 0 && !item.muted} spoken={[item.label, item.note].filter(Boolean).join(', ')} onPress={open}>
      <Badged value={item.unread} quiet={item.muted}>
        {item.chat ? <ChatFace chat={item.chat} size={FACE} /> : item.person ? <Face person={item.person} size={FACE} /> : null}
      </Badged>
    </Cell>
  );
}, (a, b) => a.item.chat === b.item.chat && a.item.person === b.item.person);

function Cell({ label, spoken, strong = false, onPress, children }: { label: string; spoken: string; strong?: boolean; onPress: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.cell, { transform: [{ scale: pressed ? 0.95 : 1 }] }]}
    >
      <View>{children}</View>
      <T
        variant="caption"
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        color={strong ? colors.ink : colors.ink2}
        style={{ fontWeight: strong ? '700' : '400', maxWidth: CELL - 4 }}
      >
        {label}
      </T>
    </Pressable>
  );
}

/** One quiet row before a username is chosen. Closing it keeps Profile as the way in. */
function Invitation({ person }: { person: { name: string; avatarUrl: string | null } }) {
  const { colors } = useTheme();
  const [hidden, setHidden] = useAccountValue('pg.socialInviteHidden', asFlag);
  if (hidden !== null) return null;
  return (
    <Row style={{ paddingLeft: GUTTER, paddingRight: SPACE.md, paddingVertical: SPACE.sm, gap: SPACE.md }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/social-setup')}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, opacity: pressed ? 0.6 : 1 })}
      >
        <View>
          <Avatar name={person.name} uri={person.avatarUrl} size={36} />
        </View>
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1}>
            Add your friends
          </T>
          <T variant="caption" numberOfLines={1}>
            Chat, call and compare weeks
          </T>
        </View>
      </Pressable>
      <IconButton icon={X} label="Hide" plain size={36} color={colors.ink2} onPress={() => setHidden(true)} />
    </Row>
  );
}

function LockedRow() {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/social-setup')}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACE.sm,
        paddingHorizontal: GUTTER,
        paddingVertical: SPACE.md,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <T variant="strong" style={{ flex: 1 }}>
        Unlock your messages
      </T>
      <ChevronRight size={18} color={colors.ink2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: { width: CELL, alignItems: 'center', gap: 6 },
  plus: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 23,
    height: 23,
    borderRadius: RADIUS.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  all: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 48, paddingLeft: SPACE.sm, paddingRight: SPACE.md, marginBottom: SPACE.xl },
});
