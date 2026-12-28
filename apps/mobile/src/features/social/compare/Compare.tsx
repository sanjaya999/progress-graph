/** Compare: lines, faces, places and percentages. It never says what anyone did. */
import { addDays, DUEL_RANGES, duelDateKeys, rankDuel } from '@progress-graph/core';
import type { Duel, DuelRange, SocialPerson, SocialProfile } from '@progress-graph/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, EmptyState, ListRow, Loading, Row, Section, Segmented, T, Toggle } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { social, useChat, useChats, useDuel, usePeople } from '../../../lib/social';
import type { Chat } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { reloadBoard } from '../../stepBoard/parts';
import { StepBoardList } from '../../stepBoard/StepBoardList';
import { ChatFace, Face, FacePile, firstName } from '../Face';
import { Page, PageHeader, useAction } from '../kit';
import { COMPARE_SHARES, compareDetail } from '../people/PersonProfile';
import { PersonRow } from '../people/PersonRow';
import { keyDate, keyDay, keyLetter } from '../when';
import { CHART_HEIGHT, DuelChart, LineKey } from './DuelChart';
import type { ChartPlayer } from './DuelChart';
import { gapLine, headline, ordinal } from './standing';

const RANGES: ReadonlyArray<{ value: DuelRange; label: string }> = [
  { value: DUEL_RANGES[0], label: 'This week' },
  { value: DUEL_RANGES[1], label: 'Last week' },
  { value: DUEL_RANGES[2], label: '30 days' },
];

export type CompareView = 'progress' | 'steps';
const VIEWS: ReadonlyArray<{ value: CompareView; label: string }> = [
  { value: 'progress', label: 'Progress' },
  { value: 'steps', label: 'Steps' },
];

/** Told apart without color. After these the faces alone do it. */
const DASHES = [undefined, '7 6', '1.5 6', '12 5 1.5 5'];
/** More lines than this hide each other; the list below still has everyone. */
const MOST_LINES = 6;

type Player = Duel['players'][number] & { rank: number; score: number };

/** With all friends there is a second choice, their steps this week. A chat compares progress only. */
export function Compare({ me, chatId, view: first = 'progress' }: { me: SocialProfile; chatId?: string; view?: CompareView }) {
  const [view, setView] = useState(first);
  if (chatId) return <Progress me={me} chatId={chatId} />;
  const choice = (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md }}>
      <Segmented options={VIEWS} value={view} onChange={setView} />
    </View>
  );
  return view === 'steps' ? <Steps me={me} choice={choice} /> : <Progress me={me} choice={choice} />;
}

function Steps({ me, choice }: { me: SocialProfile; choice: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const pull = async () => {
    setRefreshing(true);
    await reloadBoard();
    setRefreshing(false);
  };
  return (
    <Page>
      <PageHeader title="Compare" />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
      >
        {choice}
        <StepBoardList myId={me.id} onAddFriends={() => router.push('/people')} />
      </ScrollView>
    </Page>
  );
}

function Progress({ me, chatId, choice }: { me: SocialProfile; chatId?: string; choice?: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const chat = useChat(chatId ?? '');
  const { chats, loading: chatsLoading } = useChats();
  const { friends } = usePeople();
  const [range, setRange] = useState<DuelRange>('week');
  const { duel, loading, refresh } = useDuel(range, chatId);
  const [refreshing, setRefreshing] = useState(false);
  const pull = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  // Someone turned it on or off here, me included: the lines on screen are out of date.
  const switches = chat ? [chat.me, ...chat.others].map((member) => `${member.person.id}:${member.compare}`).join() : null;
  const drawnFor = useRef(switches);
  useEffect(() => {
    if (switches === drawnFor.current) return;
    const isFirst = drawnFor.current === null;
    drawnFor.current = switches;
    if (!isFirst) void refresh();
  }, [switches, refresh]);

  const people = useMemo(() => {
    const known = new Map<string, SocialPerson>(friends.map((person) => [person.id, person]));
    for (const other of chats) for (const { person } of other.others) if (!known.has(person.id)) known.set(person.id, person);
    known.set(me.id, me);
    return known;
  }, [friends, chats, me]);

  const isOff = chat !== null && !chat.me.compare;
  const others = duel?.players.filter((player) => player.userId !== me.id) ?? [];
  const title = chat ? (chat.kind === 'dm' ? `You and ${firstName(chat.title)}` : chat.title) : 'Compare';

  let body;
  if (chatId && !chat) body = chatsLoading ? <Loading /> : <EmptyState text="This chat isn’t here any more" />;
  else if (isOff) body = <TurnOn chat={chat} />;
  else if (!duel) {
    body = loading ? (
      <View style={{ height: CHART_HEIGHT + 90, justifyContent: 'center' }}>
        <Loading />
      </View>
    ) : (
      <EmptyState text="Can’t load Compare" action={<Button small variant="secondary" label="Retry" onPress={() => void refresh()} />} />
    );
  } else if (!others.length) body = <Alone chat={chat} me={me} hasFriends={friends.length > 0} />;
  else if (!duel.players.some((player) => player.points.length)) body = <FirstDay people={others.flatMap((player) => people.get(player.userId) ?? [])} me={me} onLastWeek={() => setRange('last_week')} />;
  else body = <Board key={range} duel={duel} range={range} me={me} people={people} />;

  return (
    <Page>
      <PageHeader title={title} leading={chat ? <ChatFace chat={chat} size={36} /> : undefined} />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
      >
        {choice}
        {isOff ? null : (
          <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md }}>
            <Segmented options={RANGES} value={range} onChange={setRange} />
          </View>
        )}
        {body}
        {chat && !isOff ? (
          <View style={{ marginTop: SPACE.xl }}>
            <Divider />
            <CompareRow chat={chat} />
          </View>
        ) : null}
        {!chatId && friends.length ? <Sharing friends={friends} chats={chats} onChanged={refresh} /> : null}
      </ScrollView>
    </Page>
  );
}

function dayLabels(duel: Duel, range: DuelRange): string[] {
  const counted = Math.max(0, ...duel.players.map((player) => player.points.length));
  if (range !== '30d') {
    // The whole week, so the faces travel across it day by day.
    return duelDateKeys(duel.startDateKey, addDays(duel.startDateKey, 6)).map(keyLetter);
  }
  const keys = duelDateKeys(duel.startDateKey, duel.endDateKey).slice(0, counted);
  const marks = new Set([0, Math.floor((keys.length - 1) / 2), keys.length - 1]);
  return keys.map((key, index) => (marks.has(index) ? keyDate(key) : ''));
}

function Board({ duel, range, me, people }: { duel: Duel; range: DuelRange; me: SocialProfile; people: ReadonlyMap<string, SocialPerson> }) {
  const { width } = useWindowDimensions();
  const [day, setDay] = useState<number | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const nameOf = useCallback((id: string) => (id === me.id ? 'You' : firstName(people.get(id)?.name ?? 'Someone')), [people, me.id]);

  const ranked = useMemo(() => rankDuel(duel.players), [duel.players]);
  const labels = useMemo(() => dayLabels(duel, range), [duel, range]);
  const dashes = useMemo(() => {
    const rivals = ranked.filter((player) => player.userId !== me.id);
    // One rival needs no pattern: weight and color already set the two lines apart.
    return new Map(rivals.map((player, index) => [player.userId, rivals.length === 1 ? undefined : DASHES[(index + 1) % DASHES.length]]));
  }, [ranked, me.id]);

  const lines = useMemo<ChartPlayer[]>(() => {
    const top = ranked.filter((player) => player.userId === me.id || player.userId === focus);
    const rest = ranked.filter((player) => !top.includes(player)).slice(0, MOST_LINES - top.length);
    return ranked
      .filter((player) => top.includes(player) || rest.includes(player))
      .flatMap((player) => {
        const person = people.get(player.userId);
        return person ? [{ userId: player.userId, person, points: player.points, isMe: player.userId === me.id, dash: dashes.get(player.userId) }] : [];
      });
  }, [ranked, focus, people, me.id, dashes]);

  const standings = useMemo(
    () => (day === null ? ranked : rankDuel(ranked.map((player) => ({ ...player, points: player.points.slice(0, day + 1) })))),
    [ranked, day],
  );
  const title = headline(standings, me.id, nameOf);
  const week = range === 'last_week' ? `${keyDate(duel.startDateKey)} – ${keyDate(duel.endDateKey)}` : 'Through yesterday';
  const when = day === null ? week : keyDay(addDays(duel.startDateKey, day));
  const description = [title, ...ranked.map((player) => `${nameOf(player.userId)} ${ordinal(player.rank)}${player.percent === null ? '' : `, ${player.percent} percent`}`)].join('. ');

  return (
    <View>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xl, paddingBottom: SPACE.sm }}>
        <T variant="title" accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
          {title}
        </T>
        <T variant="label">{when}</T>
      </View>
      <DuelChart players={lines} labels={labels} width={width} focus={focus} description={description} onScrub={setDay} />
      <View style={{ paddingTop: SPACE.lg }}>
        {standings.map((player, index) => (
          <View key={player.userId}>
            {index ? <Divider inset={GUTTER} /> : null}
            <Standing
              player={player}
              leader={standings[0]}
              person={people.get(player.userId) ?? null}
              name={player.userId === me.id ? 'You' : (people.get(player.userId)?.name ?? 'Someone')}
              isMe={player.userId === me.id}
              dash={dashes.get(player.userId)}
              focused={focus === player.userId}
              onPress={() => {
                haptics.select();
                setFocus((held) => (held === player.userId ? null : player.userId));
              }}
            />
          </View>
        ))}
      </View>
      {duel.record && duel.record.wins + duel.record.losses + duel.record.ties > 0 ? <Record record={duel.record} /> : null}
    </View>
  );
}

function Standing({
  player,
  leader,
  person,
  name,
  isMe,
  dash,
  focused,
  onPress,
}: {
  player: Player;
  leader: Player;
  person: SocialPerson | null;
  name: string;
  isMe: boolean;
  dash: string | undefined;
  focused: boolean;
  onPress: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const isFirst = player.rank === 1;
  const gap = gapLine(player, leader);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={`${ordinal(player.rank)}, ${name}, ${gap}${player.percent === null ? '' : `, ${player.percent} percent`}`}
      accessibilityHint="Shows this line"
      android_ripple={{ color: colors.hairline }}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md, backgroundColor: focused ? surfaces.sunken : 'transparent' }}
    >
      <T variant="strong" color={isFirst ? colors.ink : colors.ink2} maxFontSizeMultiplier={1.4} style={{ minWidth: 20, fontSize: 17, textAlign: 'center' }}>
        {player.rank}
      </T>
      {person ? <Face person={person} size={isFirst ? 48 : 42} on={surfaces.canvas} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <T variant="strong" numberOfLines={1} style={{ fontSize: 16 }}>
          {name}
        </T>
        <Row style={{ gap: SPACE.sm }}>
          <LineKey isMe={isMe} dash={dash} />
          <T variant="label">{gap}</T>
        </Row>
      </View>
      <T variant="heading" color={player.percent === null ? colors.ink3 : colors.ink}>
        {player.percent === null ? '–' : `${player.percent}%`}
      </T>
    </Pressable>
  );
}

function Record({ record: { wins, losses, ties } }: { record: NonNullable<Duel['record']> }) {
  const { colors } = useTheme();
  const cells = [
    { label: 'Won', value: wins },
    { label: 'Lost', value: losses },
    { label: 'Tied', value: ties },
  ];
  return (
    <Section title="Last 8 weeks">
      <Row style={{ marginHorizontal: GUTTER, borderWidth: HAIRLINE, borderColor: colors.hairline, borderRadius: RADIUS.lg, paddingVertical: SPACE.lg }}>
        {cells.map(({ label, value }, index) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label} ${value}`}
            style={{ flex: 1, alignItems: 'center', borderLeftWidth: index ? HAIRLINE : 0, borderLeftColor: colors.hairline }}
          >
            <T variant="title">{value}</T>
            <T variant="label">{label}</T>
          </View>
        ))}
      </Row>
    </Section>
  );
}

// ---- Before there is anything to draw ----

function Calm({ people, title, detail, action }: { people: readonly SocialPerson[]; title: string; detail?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: SPACE.sm, paddingHorizontal: GUTTER, paddingTop: 56, paddingBottom: SPACE.xxl }}>
      {people.length ? <FacePile people={people} size={72} max={4} /> : null}
      <T variant="heading" accessibilityRole="header" style={{ textAlign: 'center', marginTop: SPACE.md }}>
        {title}
      </T>
      {detail ? (
        <T variant="label" style={{ textAlign: 'center' }}>
          {detail}
        </T>
      ) : null}
      {action ? <View style={{ marginTop: SPACE.md, alignSelf: 'stretch', alignItems: 'center' }}>{action}</View> : null}
    </View>
  );
}

const facesOf = (chat: Chat) => [chat.me, ...chat.others].map((member) => member.person);

function TurnOn({ chat }: { chat: Chat }) {
  const { busy, run } = useAction();
  const name = firstName(chat.title);
  const theyAre = chat.kind === 'dm' && chat.others[0]?.compare;
  return (
    <Calm
      people={facesOf(chat)}
      title={chat.kind === 'dm' ? `Compare with ${name}` : 'Compare here'}
      detail={theyAre ? `${name} is ready. ${COMPARE_SHARES}` : COMPARE_SHARES}
      action={
        <Button
          label="Turn on"
          style={{ alignSelf: 'stretch' }}
          loading={busy === 'compare'}
          onPress={() => void run('compare', () => social.setCompare(chat.id, true).then(haptics.success))}
        />
      }
    />
  );
}

/** I am in, nobody else is yet. */
function Alone({ chat, me, hasFriends }: { chat: Chat | null; me: SocialProfile; hasFriends: boolean }) {
  if (chat) {
    return chat.kind === 'dm' ? (
      <Calm people={facesOf(chat)} title={`Waiting for ${firstName(chat.title)}`} detail="Starts once you both turn it on" />
    ) : (
      <Calm people={facesOf(chat)} title="Nobody else yet" detail="Lines show once others turn it on" />
    );
  }
  return hasFriends ? (
    <Calm people={[me]} title="Nobody else yet" detail="Turn it on with a friend below" />
  ) : (
    <Calm people={[me]} title="Compare with friends" action={<Button label="Add friends" onPress={() => router.push('/people')} />} />
  );
}

/** Only finished days count, so a week has nothing to draw on its first one. */
function FirstDay({ people, me, onLastWeek }: { people: SocialPerson[]; me: SocialProfile; onLastWeek: () => void }) {
  return <Calm people={[me, ...people]} title="Everyone starts level" detail="First line tomorrow" action={<Button small variant="secondary" label="See last week" onPress={onLastWeek} />} />;
}

// ---- Who sees my line ----

/** Compare's switch for one chat. */
export function CompareRow({ chat }: { chat: Chat }) {
  const { run } = useAction();
  return (
    <ListRow
      title="Compare"
      detail={compareDetail(chat)}
      right={<Toggle label="Compare" value={chat.me.compare} onChange={(next) => void run('compare', () => social.setCompare(chat.id, next))} />}
    />
  );
}

function Sharing({ friends, chats, onChanged }: { friends: SocialPerson[]; chats: Chat[]; onChanged: () => Promise<void> }) {
  const { run } = useAction();
  const direct = useMemo(() => new Map(chats.filter((chat) => chat.kind === 'dm' && chat.others[0]).map((chat) => [chat.others[0].person.id, chat])), [chats]);
  const set = (person: SocialPerson, on: boolean) =>
    run('compare', async () => {
      await social.setCompare(direct.get(person.id)?.id ?? (await social.openDirect(person.id)), on);
      await onChanged();
    });
  return (
    <Section title="Friends">
      {friends.map((person) => {
        const chat = direct.get(person.id);
        const isOn = chat?.me.compare ?? false;
        const theirs = chat?.others[0]?.compare ?? false;
        const detail = isOn ? (theirs ? 'On for both' : 'Waiting for them') : theirs ? 'Ready when you are' : 'Off';
        return (
          <PersonRow
            key={person.id}
            person={person}
            detail={detail}
            right={<Toggle label={`Compare with ${person.name}`} value={isOn} onChange={(on) => void set(person, on)} />}
          />
        );
      })}
    </Section>
  );
}
