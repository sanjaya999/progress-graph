/** A chat's people, name, switches and shared pictures. */
import { SOCIAL_LIMITS } from '@progress-graph/core';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ChartLine, EyeOff, LogOut, Pencil, UserPlus } from 'lucide-react-native';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, EmptyState, Field, ListRow, Loading, Section, Sheet, T, Toggle } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { social, useChat, useChats, useMediaUri, useThread } from '../../../lib/social';
import type { Chat, ChatMedia, ChatMember, ChatMessage } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { CompareRow } from '../compare/Compare';
import { ChatFace, firstName } from '../Face';
import { openChat, openCompare, openPerson, Page, PageHeader, useAction } from '../kit';
import { PersonRow } from '../people/PersonRow';
import { PickFriends, usePicked } from '../people/PickFriends';
import { clockTime, dayLabel } from '../when';
import { MediaViewer } from './MediaViewer';
import type { Viewing } from './MediaViewer';
import { isClosed } from './Thread';

const COLUMNS = 3;
const GAP = 2;
/** Pictures the viewer holds around the one opened. */
const AROUND = 15;

export function ChatInfoScreen({ id }: { id: string }) {
  const chat = useChat(id);
  const { loading } = useChats();
  return (
    <Page>
      <PageHeader title={chat?.kind === 'group' ? 'Group' : 'Chat'} />
      {chat ? <Info chat={chat} /> : loading ? <Loading /> : <EmptyState text="This chat isn’t here any more" />}
    </Page>
  );
}

interface Shared {
  media: ChatMedia;
  message: ChatMessage;
}

function Info({ chat }: { chat: Chat }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { messages, loading, hasMore, loadMore } = useThread(chat.id);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const shared = useMemo<Shared[]>(
    () => messages.flatMap((message) => message.media.filter((media) => media.kind !== 'voice').map((media) => ({ media, message }))),
    [messages],
  );
  const side = (width - GAP * (COLUMNS - 1)) / COLUMNS;
  const open = useCallback(
    (index: number) => {
      const from = Math.max(0, index - AROUND);
      const { message } = shared[index];
      setViewing({
        media: shared.slice(from, index + AROUND + 1).map((item) => item.media),
        index: index - from,
        title: `${message.mine ? 'You' : firstName(message.sender.name)}, ${dayLabel(message.createdAt)} ${clockTime(message.createdAt)}`,
      });
    },
    [shared],
  );
  const renderItem = useCallback(({ item, index }: { item: Shared; index: number }) => <Tile media={item.media} side={side} index={index} onOpen={open} />, [side, open]);
  return (
    <>
      <FlatList
        data={shared}
        numColumns={COLUMNS}
        keyExtractor={({ media }) => media.id}
        renderItem={renderItem}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + SPACE.xxl }}
        initialNumToRender={12}
        windowSize={7}
        ListHeaderComponent={<About chat={chat} />}
        ListEmptyComponent={
          loading ? null : (
            <T variant="label" style={{ paddingHorizontal: GUTTER }}>
              {hasMore ? 'None in the newest messages' : 'None yet'}
            </T>
          )
        }
        ListFooterComponent={
          hasMore ? (
            <View style={{ alignItems: 'center', paddingTop: SPACE.lg }}>
              <Button small variant="secondary" label="Show older" loading={loading} onPress={loadMore} />
            </View>
          ) : null
        }
      />
      <MediaViewer viewing={viewing} onClose={() => setViewing(null)} />
    </>
  );
}

const Tile = memo(function Tile({ media, side, index, onOpen }: { media: ChatMedia; side: number; index: number; onOpen: (index: number) => void }) {
  const { surfaces } = useTheme();
  const { uri } = useMediaUri(media);
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={media.kind === 'gif' ? 'GIF' : 'Photo'} onPress={() => onOpen(index)} style={{ width: side, height: side, backgroundColor: surfaces.sunken }}>
      <Image
        source={uri ? { uri } : null}
        placeholder={media.blur ? { uri: media.blur } : null}
        placeholderContentFit="cover"
        cachePolicy={media.link ? 'memory-disk' : 'memory'}
        contentFit="cover"
        autoplay={false}
        accessible={false}
        style={StyleSheet.absoluteFill}
      />
    </Pressable>
  );
});

function About({ chat }: { chat: Chat }) {
  const { colors } = useTheme();
  const { run } = useAction();
  const [sheet, setSheet] = useState<'name' | 'add' | null>(null);
  const [pressed, setPressed] = useState<ChatMember | null>(null);
  const isGroup = chat.kind === 'group';
  const isAdmin = isGroup && chat.me.role === 'admin';
  const [other] = chat.others;
  const closed = isClosed(chat);
  const back = () => router.dismissTo('/chats');
  const leave = () =>
    Alert.alert(`Leave ${chat.title}?`, 'You stop getting its messages.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => void run('leave', () => social.leave(chat.id)).then((worked) => worked && back()) },
    ]);

  return (
    <View>
      <View style={{ alignItems: 'center', gap: SPACE.xs, padding: GUTTER, paddingTop: SPACE.xxl }}>
        <ChatFace chat={chat} size={104} />
        <T variant="heading" style={{ textAlign: 'center', marginTop: SPACE.sm }}>
          {chat.title}
        </T>
        <T variant="label">{isGroup ? `${chat.others.length + 1} members` : other?.person.username ? `@${other.person.username}` : ''}</T>
      </View>
      <Divider />
      {isGroup ? <ListRow icon={Pencil} title="Name" detail={chat.title} onPress={() => setSheet('name')} /> : null}
      {closed ? null : (
        <>
          <ListRow icon={ChartLine} title="Open Compare" onPress={() => openCompare(chat.id)} />
          <Divider inset={GUTTER} />
          <CompareRow chat={chat} />
          <Divider inset={GUTTER} />
        </>
      )}
      <ListRow title="Mute" detail={chat.muted ? 'No notifications' : undefined} right={<Toggle label="Mute" value={chat.muted} onChange={(on) => void run('mute', () => social.setMuted(chat.id, on))} />} />
      <T variant="caption" style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}>
        People in a call can see each other’s internet address.
      </T>
      <Section title={isGroup ? 'Members' : 'Person'} action={isAdmin ? <Button small variant="secondary" icon={UserPlus} label="Add" onPress={() => setSheet('add')} /> : null}>
        {isGroup ? <PersonRow person={chat.me.person} detail={chat.me.role === 'admin' ? 'You · Admin' : 'You'} /> : null}
        {chat.others.map((member) => (
          <PersonRow
            key={member.person.id}
            person={member.person}
            online={member.online}
            detail={isGroup && member.role === 'admin' ? 'Admin' : undefined}
            onPress={closed ? undefined : () => (isAdmin ? setPressed(member) : openPerson(member.person))}
          />
        ))}
      </Section>
      <View style={{ marginTop: SPACE.lg }}>
        <Divider />
        {isGroup ? (
          <ListRow icon={LogOut} title="Leave group" color={colors.miss} onPress={leave} />
        ) : (
          <ListRow icon={EyeOff} title="Hide chat" detail="Until the next message" onPress={() => void run('hide', () => social.leave(chat.id)).then((worked) => worked && back())} />
        )}
      </View>
      <Section title="Photos">{null}</Section>
      <NameSheet chat={chat} visible={sheet === 'name'} onClose={() => setSheet(null)} />
      <AddSheet chat={chat} visible={sheet === 'add'} onClose={() => setSheet(null)} />
      <MemberSheet chat={chat} member={pressed} onClose={() => setPressed(null)} />
    </View>
  );
}

function NameSheet({ chat, visible, onClose }: { chat: Chat; visible: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, run } = useAction();
  const title = (draft ?? chat.title).trim();
  const closed = () => {
    setDraft(null);
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      title="Group name"
      onClose={closed}
      footer={<Button label="Save" disabled={!title || title === chat.title} loading={busy === 'name'} onPress={() => void run('name', () => social.renameGroup(chat.id, title)).then((worked) => worked && onClose())} />}
    >
      <Field accessibilityLabel="Group name" value={draft ?? chat.title} onChangeText={setDraft} maxLength={SOCIAL_LIMITS.groupTitle} autoFocus />
    </Sheet>
  );
}

function AddSheet({ chat, visible, onClose }: { chat: Chat; visible: boolean; onClose: () => void }) {
  const [picked, toggle, clear] = usePicked();
  const { busy, run } = useAction();
  const inside = useMemo(() => new Set(chat.others.map((member) => member.person.id)), [chat.others]);
  const closed = () => {
    clear();
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      title="Add members"
      onClose={closed}
      full
      scroll={false}
      footer={
        <Button
          label={picked.size ? `Add ${picked.size}` : 'Add'}
          disabled={!picked.size}
          loading={busy === 'add'}
          onPress={() => void run('add', () => social.addMembers(chat.id, [...picked]).then(haptics.success)).then((worked) => worked && onClose())}
        />
      }
    >
      <PickFriends picked={picked} onToggle={toggle} exclude={inside} limit={SOCIAL_LIMITS.groupMembers - 1 - chat.others.length} />
    </Sheet>
  );
}

/** What an admin can do with a member. */
function MemberSheet({ chat, member, onClose }: { chat: Chat; member: ChatMember | null; onClose: () => void }) {
  const { colors } = useTheme();
  const { run } = useAction();
  const [isOpen, setOpen] = useState(true);
  const held = useRef(member);
  if (member) held.current = member;
  /** Runs once the sheet is away. */
  const next = useRef<(() => void) | null>(null);
  const shown = held.current;
  if (!shown) return null;
  const { person, role } = shown;
  const name = firstName(person.name);
  const then = (task: () => void) => () => {
    next.current = task;
    setOpen(false);
  };
  const closed = () => {
    const task = next.current;
    next.current = null;
    onClose();
    setOpen(true);
    task?.();
  };
  const remove = () =>
    Alert.alert(`Remove ${name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run('remove', () => social.removeMember(chat.id, person.id)) },
    ]);
  const isAdmin = role === 'admin';
  return (
    <Sheet visible={member !== null && isOpen} title={person.name} onClose={closed}>
      <View style={{ marginHorizontal: -GUTTER, marginVertical: -SPACE.md }}>
        <ListRow title="Message" onPress={then(() => void run('open', async () => openChat(await social.openDirect(person.id))))} />
        <ListRow title="View profile" onPress={then(() => openPerson(person))} />
        <ListRow title={isAdmin ? 'Remove as admin' : 'Make admin'} onPress={then(() => void run('role', () => social.setRole(chat.id, person.id, isAdmin ? 'member' : 'admin')))} />
        <ListRow title="Remove from group" color={colors.miss} onPress={then(remove)} />
      </View>
    </Sheet>
  );
}
