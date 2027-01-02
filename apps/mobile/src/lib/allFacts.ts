/**
 * The one true line each tile on All shows, from what the app's pages already hold, and its small
 * drawing. Nothing is estimated: with nothing to tell, a tile says what to do. Free of React Native,
 * so it runs under `node --test`.
 */
import type { DocumentListing, HeatmapCell, MomentumPoint, StepBoard, WorkoutVariation } from '@progress-graph/core';
import { addDays, parseDateKey } from '@progress-graph/core';

import { setsOf, todayBlocks, todayMachines } from '../features/gym/today.ts';
import type { TodayLocal } from '../features/gym/today.ts';
import { defaultVariation, savedToday, scheduleSplits, splitKey, variationsOf } from '../features/gym/variations.ts';
import { ordinal } from '../features/social/compare/standing.ts';
import { percentText } from './analyticsView.ts';
import type { ServerCheckIn, ServerGoal, ServerReminder, ServerWorkout } from './api';
import { goalStates } from './goalStates.ts';
import { splitColors, weekView } from './gymView.ts';
import { formatNumber, timeLabel } from './numbers.ts';
import { against } from './nutritionView.ts';
import type { Against } from './nutritionView.ts';
import { planReminders } from './reminderPlan.ts';
import type { GoalState } from './reminderPlan.ts';
import { clip } from './screenTime.ts';
import type { DayStats, Usage } from './screenTime.ts';
import { mergeDaySteps } from './walk/steps.ts';
import { stepWeek } from './walk/view.ts';
import type { WalkRecord } from './walk/types.ts';
import { todaySplit } from './workoutSchedule.ts';
import type { WeeklySchedule } from './workoutSchedule.ts';

export interface Fact {
  big: string;
  sub: string;
}

const plural = (count: number, one: string) => (count === 1 ? one : `${one}s`);

// ---- Gym ----

/** Trained, begun today, still to train, or a rest day. */
export type WeekShape = 'done' | 'going' | 'open' | 'rest';

export interface GymFact extends Fact {
  /** The split's color; null on a rest day, undefined without a plan. */
  color: string | null | undefined;
  /** Monday first. */
  week: WeekShape[];
}

/** The split of today and how far it is, as the Gym page counts it. */
export function gymFact({ schedule, workouts, variations, local, today }: {
  /** Null without a plan. */
  schedule: WeeklySchedule | null;
  workouts: readonly ServerWorkout[];
  variations: readonly WorkoutVariation[];
  /** What was typed and picked today; null when nothing was. */
  local: Pick<TodayLocal, 'split' | 'variationId' | 'edits' | 'extra' | 'endedAt'> | null;
  today: string;
}): GymFact {
  if (!schedule) return { big: 'No plan', sub: 'plan your week', color: undefined, week: [] };
  const planned = todaySplit(schedule, today);
  const anyway = () => local?.split ?? scheduleSplits(schedule).find((split) => savedToday(workouts, today, split, variationsOf(variations, split))) ?? null;
  const split = planned.isRest ? anyway() : planned.label;

  const own = split === null ? [] : variationsOf(variations, split);
  const saved = split === null ? null : savedToday(workouts, today, split, own);
  const variation = own.find(({ id }) => id === local?.variationId) ?? own.find(({ id }) => id === saved?.variationId) ?? defaultVariation(own);
  const sets = setsOf(saved);
  const rows = todayBlocks(todayMachines(variation?.exercises ?? [], sets), sets, local ?? { edits: {}, extra: {} }, String).flatMap((block) => block.sets);
  const done = rows.filter((row) => row.done).length;
  const over = done > 0 && (done === rows.length || local?.endedAt != null);

  const todayDone = saved ? over : workouts.some((workout) => workout.dateKey === today);
  const week = weekView(schedule, workouts, today, todayDone, variations).map(
    (day): WeekShape => (day.state === 'trained' ? 'done' : day.isToday && done > 0 ? 'going' : day.state),
  );
  if (split === null) return { big: 'Rest', sub: 'today', color: null, week };
  return { big: split, sub: over ? 'done today' : done > 0 ? `${done}/${rows.length} sets` : 'today', color: splitColors(schedule).get(splitKey(split)), week };
}

// ---- Nutrition ----

export function foodFact(eaten: number, goal: number): Fact & Pick<Against, 'over' | 'level'> {
  const { gap, over, level } = against(eaten, goal);
  return { big: formatNumber(gap), sub: over ? 'kcal over' : 'kcal left', over, level };
}

// ---- Walk ----

/** Steps from Monday to Sunday around `today`; null for a day nothing counted or still to come. The same week and the same sum as on the Walk page. */
export function weekSteps({ today, walks, health, sensor }: {
  today: string;
  walks: readonly WalkRecord[];
  /** By day; null when the app may not read them. */
  health: ReadonlyMap<string, { steps: number; distanceM: number }> | null;
  sensor: Readonly<Record<string, number>> | null;
}): Array<number | null> {
  return stepWeek({}, today).map(({ dateKey, isAhead }) => {
    if (isAhead) return null;
    const day = health?.get(dateKey);
    return (
      mergeDaySteps({
        dateKey,
        healthConnectSteps: day?.steps ?? null,
        healthConnectDistanceM: day?.distanceM ?? null,
        sensorSteps: sensor?.[dateKey] ?? null,
        appWalks: walks.filter((walk) => walk.deletedAt === null && walk.dateKey === dateKey),
      })?.steps ?? null
    );
  });
}

/** `today`: its steps, null when they are not known. `counts`: the phone may count steps, so that no steps yet means none were walked. */
export function stepsFact(today: number | null, target: number, counts: boolean): Fact {
  const steps = today ?? (counts ? 0 : null);
  if (steps === null) return { big: 'No steps yet', sub: 'open it to count them' };
  const left = target - steps;
  return { big: `${formatNumber(steps)} ${plural(steps, 'step')}`, sub: left > 0 ? `${formatNumber(left)} to go` : 'goal reached' };
}

// ---- Analytics ----

/** The average day of the last 30, the same one Analytics compares with the 30 before. */
export function monthFact(points: readonly MomentumPoint[]): Fact {
  const rates = points.slice(-30).flatMap((point) => point.completionRate ?? []);
  if (!rates.length) return { big: 'No score', sub: 'answer a goal first' };
  return { big: percentText(rates.reduce((sum, rate) => sum + rate, 0) / rates.length), sub: 'last 30 days' };
}

/** The 90-day map in small: one path for each level, and its size. The newest week is at the right. */
export function mapPaths(cells: readonly HeatmapCell[], step: number): { levels: string[]; width: number; height: number } {
  const first = cells.length ? (parseDateKey(cells[0].dateKey).getDay() + 6) % 7 : 0;
  const columns = Math.max(1, Math.ceil((first + cells.length) / 7));
  // A cell and its round corner keep their proportion to the step.
  const [side, round] = [step * 0.86, step * 0.2];
  const line = side - 2 * round;
  const levels = ['', '', '', '', ''];
  cells.forEach(({ level }, index) => {
    const slot = first + index;
    const [x, y] = [Math.floor(slot / 7) * step, (slot % 7) * step];
    levels[level] += `M${(x + round).toFixed(1)} ${y.toFixed(1)}h${line.toFixed(1)}q${round.toFixed(1)} 0 ${round.toFixed(1)} ${round.toFixed(1)}v${line.toFixed(1)}q0 ${round.toFixed(1)} ${(-round).toFixed(1)} ${round.toFixed(1)}h${(-line).toFixed(1)}q${(-round).toFixed(1)} 0 ${(-round).toFixed(1)} ${(-round).toFixed(1)}v${(-line).toFixed(1)}q0 ${(-round).toFixed(1)} ${round.toFixed(1)} ${(-round).toFixed(1)}Z`;
  });
  return { levels, width: columns * step - (step - side), height: 7 * step - (step - side) };
}

// ---- Screen time ----

const MINUTE = 60_000;
const spoken = (ms: number) => {
  const minutes = Math.round(ms / MINUTE);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

/** Time on the phone today, against yesterday up to the same time of day. `days` end with today. */
export function screenFact(usage: Pick<Usage, 'visits'>, days: readonly DayStats[], now: number): Fact & { week: Array<number | null> } {
  const week = days.slice(-7).map((day) => (day.hasData ? day.totalMs : null));
  const [yesterday, today] = days.slice(-2);
  const minutes = Math.floor(today.totalMs / MINUTE);
  const big = `${minutes >= 60 ? `${Math.floor(minutes / 60)}h ` : ''}${minutes % 60}m`;
  if (!yesterday.hasData) return { big, sub: 'today', week };
  const then = clip(usage.visits, { start: yesterday.range.start, end: yesterday.range.start + (now - today.range.start) }).reduce((sum, visit) => sum + visit.end - visit.start, 0);
  const change = today.totalMs - then;
  const sub = Math.abs(change) < MINUTE ? 'same as yesterday' : `${spoken(Math.abs(change))} ${change < 0 ? 'less' : 'more'} today`;
  return { big, sub, week };
}

// ---- People ----

/** Messages to read, or a friend who asked. Muted chats stay quiet, as on the button at the top. */
export function chatsFact(chats: ReadonlyArray<{ unread: number; muted: boolean }>, requests: number): Fact {
  const unread = chats.reduce((sum, chat) => sum + (chat.muted ? 0 : chat.unread), 0);
  if (unread) return { big: `${formatNumber(unread)} new`, sub: plural(unread, 'message') };
  if (requests) return { big: `${requests} new`, sub: plural(requests, 'friend request') };
  return chats.length ? { big: 'No new', sub: 'messages' } : { big: 'Say hi', sub: 'add a friend' };
}

/** The place among friends this week; null without one. */
export function boardFact(board: StepBoard, myId: string): Fact & { rank: number | null; players: number } {
  const mine = board.thisWeek.find((row) => row.person.id === myId);
  const players = board.thisWeek.length;
  if (!board.joined || !mine) return { big: 'Join in', sub: 'with your steps', rank: null, players };
  if (players === 1) return { big: 'Just you', sub: 'add a friend', rank: null, players };
  return { big: ordinal(mine.rank), sub: 'this week', rank: mine.rank, players };
}

/** Three steps of the winners' stand, one of them mine: 2, 1, 3 as they stand, or my own place in place of the third. */
export function stand(rank: number, players: number): Array<{ place: number; height: number; mine: boolean }> {
  const places = [2, 1, Math.max(3, rank)].filter((place) => place <= players || place === rank);
  return places.map((place, index) => ({ place, height: [36, 52, 26][index], mine: place === rank }));
}

// ---- Private ----

/** `photos` and `used` are told by the vault's folder without opening it. */
export function vaultFact({ open, photos, used }: { open: boolean; photos: number; used: boolean }): Fact {
  if (!used) return { big: 'Empty', sub: 'add your first ID' };
  return { big: open ? 'Open' : 'Locked', sub: photos ? `${formatNumber(photos)} ${plural(photos, 'photo')}` : 'only on this phone' };
}

/** What lies at the top of Documents. */
export function filesFact({ documents, folders }: Pick<DocumentListing, 'documents' | 'folders'>): Fact {
  const [files, tops] = [documents.length, folders.filter((folder) => folder.parentId === null).length];
  const inFolders = `${tops} ${plural(tops, 'folder')}`;
  if (files) return { big: formatNumber(files), sub: `${plural(files, 'file')}${tops ? `, ${inFolders}` : ''}` };
  return tops ? { big: formatNumber(tops), sub: plural(tops, 'folder') } : { big: 'None yet', sub: 'add a file' };
}

// ---- Help ----

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The next reminder that will really come: one for a goal that is done today waits for its next day. */
export function reminderFact(
  reminders: readonly ServerReminder[],
  { goals, checkIns }: { goals: readonly ServerGoal[]; checkIns: readonly ServerCheckIn[] },
  today: string,
  now: Date,
): Fact {
  if (!reminders.length) return { big: 'None yet', sub: 'add a nudge' };
  const states = goalStates(goals, checkIns, today);
  const known = new Set(states.map((goal) => goal.id));
  // Today's goals leave out the one-day goals of later days, whose reminders carry their date.
  const later = reminders.flatMap(({ goalId, dateKey, title }): GoalState[] =>
    goalId && dateKey && dateKey > today && !known.has(goalId) ? [{ id: goalId, title, cadence: 'daily', periodEnd: dateKey, onDate: dateKey }] : [],
  );
  const [next] = planReminders({ reminders, goals: [...states, ...later], now });
  if (!next) return { big: 'All quiet', sub: 'nothing ahead' };
  const clock = timeLabel(`${next.date.getHours()}:${String(next.date.getMinutes()).padStart(2, '0')}`);
  const midnight = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const day = next.date < midnight(1) ? '' : next.date < midnight(2) ? 'Tomorrow, ' : `${DAYS[next.date.getDay()]}, `;
  return { big: clock, sub: `${day}${next.title}` };
}

// ---- Columns ----

/** Columns with round tops for the days of a week: today's, which is the last unless `now` says another, and the others'. Nothing stands where nothing is known. */
export function columns(values: ReadonlyArray<number | null>, high: number, { width, height }: { width: number; height: number }, now = values.length - 1): { before: string; today: string } {
  const gap = width * 0.042;
  const side = (width - gap * (values.length - 1)) / values.length;
  const round = Math.min(5, side / 3);
  const paths = values.map((value, index) => {
    if (!value || high <= 0) return '';
    const x = index * (side + gap);
    const top = height - Math.max(round, (Math.min(value, high) / high) * height);
    return `M${x.toFixed(1)} ${height}V${(top + round).toFixed(1)}q0 ${-round} ${round} ${-round}h${(side - 2 * round).toFixed(1)}q${round} 0 ${round} ${round}V${height}Z`;
  });
  return { before: paths.filter((_, index) => index !== now).join(''), today: paths[now] ?? '' };
}
