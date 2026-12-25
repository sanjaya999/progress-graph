/** Finding people, requests both ways, and friends. */
import type { FriendState, SocialPerson, SocialProfile } from '@progress-graph/core';
import { router } from 'expo-router';
import { Share2, UsersRound } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, EmptyState, Field, IconButton, ListRow, Loading, Row, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics } from '../../../lib/haptics';
import { social, useChats, usePeople, usePendingLinks, useUnsavedCode } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { openChat, openPerson, Page, PageHeader, useAction } from '../kit';
import { shareUsername } from './invite';
import { PersonRow } from './PersonRow';

type Item =
  | { type: 'title'; key: string; title: string }
  | { type: 'incoming' | 'outgoing' | 'friend'; key: string; person: SocialPerson; online: boolean };

export function People({ me, invited }: { me: SocialProfile; invited: string | null }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { friends, incoming, outgoing, loading, refresh } = usePeople();
  const { chats } = useChats();
  const links = usePendingLinks();
  const [refreshing, setRefreshing] = useState(false);

  const items = useMemo((): Item[] => {
    const online = new Set(chats.flatMap((chat) => chat.others.filter((member) => member.online).map((member) => member.person.id)));
    const section = (title: string, type: 'incoming' | 'outgoing' | 'friend', people: SocialPerson[]): Item[] =>
      people.length
        ? [{ type: 'title', key: title, title }, ...people.map((person): Item => ({ type, key: `${type}:${person.id}`, person, online: online.has(person.id) }))]
        : [];
    const byName = [...friends].sort((a, b) => a.name.localeCompare(b.name));
    return [...section('Requests', 'incoming', incoming), ...section('Friends', 'friend', byName), ...section('Sent', 'outgoing', outgoing)];
  }, [friends, incoming, outgoing, chats]);

  const renderItem = useCallback(({ item }: { item: Item }) => {
    if (item.type === 'title') {
      return (
        <T variant="label" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xl, paddingBottom: SPACE.xs }}>
          {item.title}
        </T>
      );
    }
    return <PersonItem person={item.person} type={item.type} online={item.online} />;
  }, []);

  const refreshAll = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <Page>
      <PageHeader title="People" right={<IconButton icon={Share2} label="Share my username" onPress={() => void shareUsername(me.username).catch(() => {})} />} />
      <FlatList
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refreshAll()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />
        }
        ListHeaderComponent={
          <View>
            <Search me={me} invited={invited} />
            <MyRow me={me} waiting={links.length} />
            {friends.length > 1 ? <ListRow icon={UsersRound} title="New group" onPress={() => router.push('/chat/new')} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : (
            <EmptyState
              text="No friends yet"
              action={<Button small label="Share my username" onPress={() => void shareUsername(me.username).catch(() => {})} />}
            />
          )
        }
      />
    </Page>
  );
}

function MyRow({ me, waiting }: { me: SocialProfile; waiting: number }) {
  const { colors } = useTheme();
  const isUnsaved = useUnsavedCode() !== null;
  return (
    <PersonRow
      person={me}
      detail={isUnsaved ? 'Save your recovery code' : waiting ? 'A new device is waiting' : `@${me.username} · You`}
      onPress={() => router.push('/people/me')}
      right={
        <T variant="label" color={isUnsaved || waiting ? colors.ink : undefined}>
          {isUnsaved ? 'Show' : waiting ? 'Review' : 'Edit'}
        </T>
      }
    />
  );
}

const PersonItem = memo(function PersonItem({ person, type, online }: { person: SocialPerson; type: 'incoming' | 'outgoing' | 'friend'; online: boolean }) {
  const { busy, run } = useAction();
  const open = () => openPerson(person);
  const accept = () =>
    run('accept', async () => {
      await social.acceptFriend(person.id);
      haptics.success();
    });
  return (
    <PersonRow
      person={person}
      online={online}
      onPress={open}
      right={
        type === 'incoming' ? (
          <Row style={{ gap: SPACE.sm }}>
            <Button small variant="ghost" label="Ignore" disabled={busy !== null} onPress={() => void run('ignore', () => social.removeFriend(person.id))} />
            <Button small label="Accept" loading={busy === 'accept'} onPress={() => void accept()} />
          </Row>
        ) : type === 'outgoing' ? (
          <Button small variant="secondary" label="Cancel" loading={busy === 'cancel'} onPress={() => void run('cancel', () => social.removeFriend(person.id))} />
        ) : (
          <Button
            small
            variant="secondary"
            label="Message"
            loading={busy === 'open'}
            onPress={() => void run('open', async () => openChat(await social.openDirect(person.id)))}
          />
        )
      }
    />
  );
});

type Found = { username: string; person: SocialPerson | null; state: FriendState | null; error: string | null };

function Search({ me, invited }: { me: SocialProfile; invited: string | null }) {
  const { surfaces } = useTheme();
  const [query, setQuery] = useState(invited ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const { busy, run } = useAction();
  const wanted = query.trim().replace(/^@/, '').toLowerCase();

  const search = useCallback(
    (username: string) => {
      if (!username) return;
      void run('search', async () => {
        try {
          const answer = await social.findPerson(username);
          setFound({ username, person: answer?.person ?? null, state: answer?.state ?? null, error: null });
        } catch (error) {
          setFound({ username, person: null, state: null, error: errorMessage(error) });
        }
      });
    },
    [run],
  );
  // A shared link arrives with the username filled in.
  useEffect(() => {
    if (!invited) return;
    setQuery(invited);
    search(invited);
  }, [invited, search]);

  const shown = found && found.username === wanted ? found : null;
  return (
    <View style={{ paddingTop: SPACE.lg, paddingBottom: SPACE.sm, gap: SPACE.sm }}>
      <Row style={{ paddingHorizontal: GUTTER, gap: SPACE.sm }}>
        <View style={{ flex: 1 }}>
          <Field
            placeholder="Exact username"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            returnKeyType="search"
            onSubmitEditing={() => search(wanted)}
          />
        </View>
        <Button label="Find" disabled={!wanted} loading={busy === 'search'} onPress={() => search(wanted)} />
      </Row>
      {!shown ? null : shown.person ? (
        <View style={{ backgroundColor: surfaces.sunken, paddingVertical: SPACE.xs }}>
          <FoundPerson person={shown.person} state={shown.state ?? 'none'} isMe={shown.person.id === me.id} onUnblocked={() => search(wanted)} />
        </View>
      ) : (
        <T variant="label" accessibilityLiveRegion="polite" style={{ paddingHorizontal: GUTTER }}>
          {shown.error ?? `No one called @${shown.username}`}
        </T>
      )}
    </View>
  );
}

function FoundPerson({ person, state, isMe, onUnblocked }: { person: SocialPerson; state: FriendState; isMe: boolean; onUnblocked: () => void }) {
  const { surfaces } = useTheme();
  const people = usePeople();
  const { busy, run } = useAction();
  const has = (list: SocialPerson[]) => list.some((other) => other.id === person.id);
  // The lists know what happened since the search.
  const now: FriendState = people.loading ? state : has(people.friends) ? 'friends' : has(people.outgoing) ? 'outgoing' : has(people.incoming) ? 'incoming' : state === 'blocked' ? 'blocked' : 'none';
  if (isMe) return <PersonRow person={person} detail="That’s you" on={surfaces.sunken} />;
  return (
    <PersonRow
      person={person}
      on={surfaces.sunken}
      onPress={() => openPerson(person)}
      right={
        now === 'friends' ? (
          <Button small label="Message" loading={busy === 'open'} onPress={() => void run('open', async () => openChat(await social.openDirect(person.id)))} />
        ) : now === 'incoming' ? (
          <Button small label="Accept" loading={busy === 'accept'} onPress={() => void run('accept', () => social.acceptFriend(person.id))} />
        ) : now === 'outgoing' ? (
          <T variant="label">Requested</T>
        ) : now === 'blocked' ? (
          <Button small variant="secondary" label="Unblock" loading={busy === 'unblock'} onPress={() => void run('unblock', () => social.unblock(person.id)).then((worked) => worked && onUnblocked())} />
        ) : (
          <Button small label="Add" loading={busy === 'add'} onPress={() => void run('add', () => social.requestFriend(person.id).then(haptics.success))} />
        )
      }
    />
  );
}
