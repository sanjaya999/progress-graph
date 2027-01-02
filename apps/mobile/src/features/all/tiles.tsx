/** Every tile of All with what it knows. Each has its own data, so that an answer draws one tile and not the page. */
import { computeHeatmap } from '@progress-graph/core';
import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { ComponentType } from 'react';

import { boardFact, chatsFact, filesFact, foodFact, gymFact, monthFact, reminderFact, vaultFact } from '../../lib/allFacts';
import type { Fact, GymFact } from '../../lib/allFacts';
import { MAP_DAYS } from '../../lib/analyticsView';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToday } from '../../lib/hooks';
import { FOOD } from '../../lib/nutritionView';
import { usePreferences } from '../../lib/preferences';
import { useChats, usePeople, useSocialStatus } from '../../lib/social';
import { stepBoard, useStepBoard } from '../../lib/stepBoard';
import { STORAGE_KEYS, readJson } from '../../lib/storage';
import { useTint } from '../../lib/theme';
import { useBar } from '../../lib/useBarTabs';
import { restoreLocal } from '../gym/today';
import type { TodayLocal } from '../gym/today';
import { useSchedule } from '../gym/useSchedule';
import { COLUMNS, Columns, FACES, Faces, LEVEL, Level, STEP, SmallMap, Stand, WEEK, Week, standWidth } from './art';
import { Tile } from './Tile';
import type { Editing, Place, TileId } from './Tile';
import { useScreenWeek, useVaultFolder, useWeekSteps } from './useDevice';
import { useKept } from './useKept';

interface TileProps {
  place: Place;
  editing: Editing;
}

const TURN_ON = 'Turn on';
/** Near-black, which gives the grays of a rest day in every theme. */
const NEUTRAL = '#111111';

/** A tile that shows `Live` once its switch is on. What is off asks for nothing. */
const switched = (id: Exclude<TileId, 'board' | 'reminders'>, Live: ComponentType<TileProps>, hex?: string) =>
  memo(function Switched(props: TileProps) {
    const { modules } = useBar();
    const tint = useTint(hex);
    return modules[id] === 'on' ? <Live {...props} /> : <Tile {...props} id={id} tint={tint} fact={undefined} off={TURN_ON} />;
  });

// ---- Body ----

/** Today's typing and picks on the Gym page, read again each time All comes to the front. */
function useGymToday(today: string): TodayLocal | undefined {
  const userId = useAuth().account?.id ?? '';
  const unit = usePreferences().preferences.weightUnit;
  const [local, setLocal] = useState<TodayLocal>();
  const read = useCallback(() => {
    let active = true;
    void readJson<TodayLocal>(STORAGE_KEYS.gymToday).then((stored) => active && setLocal(restoreLocal(stored, userId, today, unit)));
    return () => {
      active = false;
    };
  }, [userId, today, unit]);
  useEffect(read, [read]);
  useFocusEffect(read);
  return local;
}

const NO_VARIATIONS: never[] = [];
/** Without the workouts nobody knows which days were trained. */
const withoutWeek = (unknown: boolean, fact: GymFact): GymFact => (unknown ? { ...fact, week: [] } : fact);
const Gym = switched('gym', function GymTile(props) {
  const today = useToday();
  const [schedule] = useSchedule();
  const local = useGymToday(today);
  // The Gym page's own questions, so that it opens with their answers.
  const workouts = useKept('gym-workouts', () => api.gym.workouts({ limit: 50 }));
  const variations = useKept('gym-variations', () =>
    api.gym.variations().then(
      (answer) => answer.variations,
      (error: unknown) => {
        // A server from before variations.
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      },
    ),
  );
  const fact = useMemo(
    () =>
      schedule === undefined || local === undefined || (schedule && workouts === undefined)
        ? undefined
        : withoutWeek(workouts === null, gymFact({ schedule, workouts: workouts?.workouts ?? [], variations: variations ?? NO_VARIATIONS, local, today })),
    [schedule, local, workouts, variations, today],
  );
  const tint = useTint(fact?.color === null ? NEUTRAL : fact?.color);
  const art = useMemo(() => (fact?.week.length ? { node: <Week days={fact.week} tone={tint.tone} />, ...WEEK, right: 12, bottom: 17 } : undefined), [fact, tint]);
  return <Tile {...props} id="gym" tint={tint} fact={fact} art={art} />;
});

const Nutrition = switched(
  'nutrition',
  function NutritionTile(props) {
    const today = useToday();
    const tint = useTint(FOOD);
    const day = useKept(`nutrition:${today}`, () => api.nutrition.day(today));
    const [eaten, goal] = [day?.summary.calories, day?.target.calories];
    const fact = useMemo(() => (eaten === undefined || goal === undefined ? (day as null | undefined) : foodFact(eaten, goal)), [day, eaten, goal]);
    const art = useMemo(() => (fact ? { node: <Level level={fact.level} tint={tint} />, width: LEVEL, right: 12, bottom: 15 } : undefined), [fact, tint]);
    return <Tile {...props} id="nutrition" tint={tint} fact={fact} alert={fact?.over} art={art} />;
  },
  FOOD,
);

/** Columns in the room they have beside a number: on a narrow phone they are narrower. */
const columnsWidth = (place: Place) => Math.min(COLUMNS.width, Math.round(place.width * 0.42));

const Walk = switched('walk', function WalkTile(props) {
  const tint = useTint();
  const steps = useWeekSteps(useToday());
  const width = columnsWidth(props.place);
  const walked = steps?.week.some(Boolean);
  const art = useMemo(
    () => (steps && walked ? { node: <Columns values={steps.week} now={steps.now} target={steps.target} tone={tint.tone} width={width} />, width, right: 16, bottom: 16 } : undefined),
    [steps, walked, tint, width],
  );
  return <Tile {...props} id="walk" tint={tint} fact={steps?.fact} art={art} />;
});

// ---- Progress ----

/** A day of the map and the gap beside it, where there is room, and what the name and the number need at its left. */
const MAP_STEP = 15.1;
const MAP_WORDS = 144;
const MAP_COLUMNS = 14;

const Analytics = memo(function AnalyticsTile(props: TileProps) {
  const today = useToday();
  const tint = useTint();
  const answer = useKept(`analytics:${today}:90d:all`, () => api.analytics({ range: '90d', dateKey: today }));
  const fact = useMemo(() => (answer ? monthFact(answer.points) : answer), [answer]);
  const cells = useMemo(() => (answer ? (answer.heatmap ?? computeHeatmap(answer.points, MAP_DAYS, today)) : undefined), [answer, today]);
  const step = Math.min(MAP_STEP, (props.place.width - MAP_WORDS) / MAP_COLUMNS);
  const art = useMemo(() => (cells?.length ? { node: <SmallMap cells={cells} step={step} />, width: step * MAP_COLUMNS - 16, right: 16, bottom: 15 } : undefined), [cells, step]);
  return <Tile {...props} id="analytics" tint={tint} fact={fact} art={art} staged />;
});

const NO_ACCESS: Fact = { big: 'No access', sub: 'open it to allow it' };
const Phone = switched('phone', function PhoneTile(props) {
  const tint = useTint();
  const seen = useScreenWeek();
  const width = columnsWidth(props.place);
  const art = useMemo(() => (seen ? { node: <Columns values={seen.week} tone={tint.tone} width={width} />, width, right: 16, bottom: 16 } : undefined), [seen, tint, width]);
  return <Tile {...props} id="phone" tint={tint} fact={seen === null ? NO_ACCESS : seen} art={art} />;
});

// ---- People ----

const Chats = memo(function ChatsTile(props: TileProps) {
  const tint = useTint();
  const { state } = useSocialStatus();
  const { chats, loading } = useChats();
  const { incoming } = usePeople();
  const ready = state === 'ready' && !(loading && !chats.length);
  const fact = useMemo(() => (ready ? chatsFact(chats, incoming.length) : undefined), [ready, chats, incoming]);
  const people = useMemo(
    () => (chats.some((chat) => chat.unread && !chat.muted) ? chats.filter((chat) => chat.unread && !chat.muted).flatMap((chat) => chat.others.slice(0, 1).map((other) => other.person)) : incoming).slice(0, 2),
    [chats, incoming],
  );
  const art = useMemo(() => (people.length ? { node: <Faces people={people} />, width: people.length > 1 ? FACES.two : FACES.one, right: 12, bottom: 17 } : undefined), [people]);
  const off = state === 'setup' ? 'Set up' : state === 'locked' ? 'Unlock' : undefined;
  // A friend request stands in People, not among the chats.
  const asksFriend = ready && !props.editing.on && incoming.length > 0 && !chats.some((chat) => chat.unread && !chat.muted);
  const editing = asksFriend ? { ...props.editing, press: () => router.push('/people') } : props.editing;
  return <Tile {...props} editing={editing} id="messages" tint={tint} fact={fact} art={art} off={off} />;
});

/** The list is asked for once in this time; the page itself asks each time. */
const BOARD_MS = 30 * 60_000;
let boardAt = 0;

/** Half of a phone that is 360 wide. */
const NARROW = 172;

const Board = memo(function BoardTile(props: TileProps) {
  const tint = useTint();
  const id = useAuth().account?.id;
  const { board, status } = useStepBoard();
  useFocusEffect(
    useCallback(() => {
      if (stepBoard.getState().board && Date.now() - boardAt < BOARD_MS) return;
      boardAt = Date.now();
      void stepBoard.refresh();
    }, []),
  );
  const fact = useMemo(() => (board && id ? boardFact(board, id) : status === 'failed' ? null : undefined), [board, id, status]);
  const step = props.place.width < NARROW ? STEP.narrow : STEP.wide;
  const art = useMemo(
    () => (fact?.rank ? { node: <Stand rank={fact.rank} players={fact.players} tint={tint} step={step} />, width: standWidth(step), right: 14, bottom: 16 } : undefined),
    [fact, tint, step],
  );
  return <Tile {...props} id="board" tint={tint} fact={fact} art={art} />;
});

// ---- Private ----

const Vault = switched('vault', function VaultTile(props) {
  const tint = useTint();
  const folder = useVaultFolder();
  return <Tile {...props} id="vault" tint={tint} fact={folder && vaultFact(folder)} />;
});

const Files = switched('files', function FilesTile(props) {
  const tint = useTint();
  const top = useKept('docs:folder:top', () => api.docs.list({}));
  return <Tile {...props} id="files" tint={tint} fact={top && filesFact(top)} />;
});

// ---- Help ----

const ASK: Fact = { big: 'Ask', sub: 'about your progress' };
const CONNECT: Fact = { big: 'Connect', sub: 'a model first' };
const Assistant = switched('chat', function AssistantTile(props) {
  const tint = useTint();
  const online = useAuth().status === 'signedIn';
  const answer = useKept(online ? 'assistant-settings' : null, () => api.assistant.settings());
  return <Tile {...props} id="chat" tint={tint} fact={answer?.settings.configured === false ? CONNECT : ASK} />;
});

const Reminders = memo(function RemindersTile(props: TileProps) {
  const today = useToday();
  const tint = useTint();
  const list = useKept('reminders', () => api.reminders.list());
  const goals = useKept(`goals:${today}`, () => api.goals.list({ dateKey: today }));
  const fact = list && goals ? reminderFact(list.reminders, { goals: goals.goals, checkIns: goals.checkIns ?? [] }, today, new Date()) : list === null || goals === null ? null : undefined;
  return <Tile {...props} id="reminders" tint={tint} fact={fact} />;
});

export const TILES: Record<TileId, ComponentType<TileProps>> = {
  gym: Gym,
  nutrition: Nutrition,
  walk: Walk,
  analytics: Analytics,
  phone: Phone,
  messages: Chats,
  board: Board,
  vault: Vault,
  files: Files,
  chat: Assistant,
  reminders: Reminders,
};
