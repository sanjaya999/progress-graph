/**
 * What the Walk page says about steps: a day against the goal, the week from Monday to Sunday against
 * the one before, and thirty days. Free of React Native, so it runs under `node --test`. A day without
 * an entry in `days` is not known, which is not the same as 0.
 */
import { addDays, getIsoWeekKey, getPeriodStartDateKey, parseDateKey } from '../../../../../packages/core/src/periods.ts';
import { formatNumber } from '../numbers.ts';
import { estimateStepCalories } from './calories.ts';
import { walkStreak } from './math.ts';
import { realWalks } from './ride.ts';
import { nonWalkSteps } from './steps.ts';
import type { WalkRecord } from './types.ts';

export type StepDays = Readonly<Record<string, number>>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (dateKey: string) => WEEKDAYS[parseDateKey(dateKey).getDay()];
export const dated = (dateKey: string) => `${MONTHS[Number(dateKey.slice(5, 7)) - 1]} ${Number(dateKey.slice(8))}`;
/** "Today", "Yesterday", "Tuesday, Dec 29", with the year when it is another one. */
export function dayWord(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, -1)) return 'Yesterday';
  return `${weekdayOf(dateKey)}, ${dated(dateKey)}${dateKey.slice(0, 4) === today.slice(0, 4) || dateKey > addDays(today, -90) ? '' : `, ${dateKey.slice(0, 4)}`}`;
}

const mondayOf = (dateKey: string) => getPeriodStartDateKey(getIsoWeekKey(dateKey), 'weekly');
const weekFrom = (monday: string) => Array.from({ length: 7 }, (_, index) => addDays(monday, index));
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
/** "8k", "56k", "7.5k", and "500" below a thousand. */
export const inThousands = (value: number) => (value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(Math.round(value)));

// ---- A day ----

export interface Against {
  percent: number;
  /** How far the badge is filled, 0 to 1. */
  level: number;
  isFull: boolean;
  left: number;
}
export function againstGoal(steps: number, goal: number): Against {
  return { percent: goal > 0 ? Math.round((steps / goal) * 100) : 0, level: goal > 0 ? Math.min(1, steps / goal) : 0, isFull: goal > 0 && steps >= goal, left: Math.max(0, goal - steps) };
}

export interface StepDay {
  dateKey: string;
  steps: number | null;
  isToday: boolean;
  isAhead: boolean;
}

/** Monday to Sunday around `today`. */
export const stepWeek = (days: StepDays, today: string): StepDay[] =>
  weekFrom(mondayOf(today)).map((dateKey) => ({ dateKey, steps: days[dateKey] ?? null, isToday: dateKey === today, isAhead: dateKey > today }));

/** The week's seven goals are done while today's is not, so nothing needs to push. */
export const isCalm = (days: StepDays, goal: number, today: string) =>
  goal > 0 && (days[today] ?? 0) < goal && sum(stepWeek(days, today).map(({ steps }) => steps ?? 0)) >= 7 * goal;

export interface DayFigures {
  steps: number;
  distanceM: number;
  movingMs: number;
  /** Null while the weight is not known. */
  caloriesKcal: number | null;
}

/** One day's steps, distance, walking time and calories, each step counted once. */
export function dayFigures(dateKey: string, days: { steps: StepDays; distanceM: StepDays }, feed: readonly WalkRecord[], weightKg: number | null): DayFigures {
  const walks = realWalks(feed).filter((walk) => walk.dateKey === dateKey);
  const steps = days.steps[dateKey] ?? 0;
  const extra = estimateStepCalories(nonWalkSteps(steps, walks), weightKg);
  return {
    steps,
    distanceM: days.distanceM[dateKey] ?? sum(walks.map((walk) => walk.distanceM)),
    movingMs: sum(walks.map((walk) => walk.movingMs)),
    caloriesKcal: weightKg !== null ? sum(walks.map((walk) => walk.caloriesKcal ?? 0)) + (extra ?? 0) : null,
  };
}

interface Covered { steps: number; distanceM: number }

/** The day with the walk that is being recorded. `read` is what of it the day's own count already held when it was last read. */
export const withLive = (day: DayFigures, live: (Covered & { movingMs: number }) | null, read: Covered = { steps: 0, distanceM: 0 }): DayFigures =>
  live
    ? { ...day, steps: day.steps + Math.max(0, live.steps - read.steps), distanceM: day.distanceM + Math.max(0, live.distanceM - read.distanceM), movingMs: day.movingMs + live.movingMs }
    : day;

// ---- The week as a race ----

/** Fewer finished days than this say nothing about the rest of the week. */
const LEAST_DAYS = 4;

export interface WeekRace {
  today: number;
  /** Steps since Monday at the end of each day up to today, and of all seven days of the week before; null without any. */
  run: number[];
  before: number[] | null;
  total: number;
  aim: number;
  /** Where the week ends at the pace of the last two weeks; null when that cannot be said. */
  end: number | null;
  /** The day the goal is likely reached. */
  reach: string | null;
}

const addUp = (values: readonly number[]) => {
  let total = 0;
  return values.map((value) => (total += value));
};

export function weekRace(days: StepDays, goal: number, today: string): WeekRace {
  const keys = weekFrom(mondayOf(today));
  const at = keys.indexOf(today);
  const run = addUp(keys.slice(0, at + 1).map((key) => days[key] ?? 0));
  const old = keys.map((key) => addDays(key, -7));
  const before = old.some((key) => (days[key] ?? 0) > 0) ? addUp(old.map((key) => days[key] ?? 0)) : null;
  const total = run[at];
  const aim = 7 * goal;

  const lately = Array.from({ length: 14 }, (_, index) => days[addDays(today, -1 - index)]).filter((value): value is number => value !== undefined);
  if (lately.length < LEAST_DAYS || at === 6) return { today: at, run, before, total, aim, end: null, reach: null };
  const pace = sum(lately) / lately.length;
  let end = total + Math.max(0, pace - (days[today] ?? 0));
  let reach = total < aim && end >= aim ? at : -1;
  for (let day = at + 1; day < 7; day++) {
    end += pace;
    if (total < aim && reach < 0 && end >= aim) reach = day;
  }
  return { today: at, run, before, total, aim, end: end > total ? end : null, reach: reach < 0 ? null : reach === at ? 'today' : `on ${weekdayOf(keys[reach])}` };
}

/** The line on the goal: what is left, and when it is likely reached. Never a day that cannot be known. */
export const raceSentence = ({ total, aim, reach }: WeekRace) =>
  total >= aim ? `${formatNumber(total - aim)} past ${formatNumber(aim)}` : `${formatNumber(aim - total)} to go${reach ? `, likely ${reach}` : ''}`;

export interface Headline { figure: string; unit: string; beside: string }

/** `picked` is a day of the week under the finger, 0 for Monday; null at rest. */
export function raceHeadline({ run, before, today, total }: WeekRace, picked: number | null): Headline {
  const at = picked === null ? today : Math.min(picked, today);
  const lead = before ? run[at] - before[at] : 0;
  return {
    figure: formatNumber(run[at]),
    unit: at === today ? 'steps this week' : `steps by ${WEEKDAYS[(at + 1) % 7]}`,
    beside: !before ? (total ? 'your first week here' : 'starts today') : lead === 0 ? 'level with last week' : `${formatNumber(Math.abs(lead))} ${lead > 0 ? 'ahead of' : 'behind'} last week`,
  };
}

/** Where everything of the week's graph stands, in dp on its card. */
export interface RaceBox { left: number; right: number; top: number; bottom: number; numbers: number }

export function raceGraph(race: WeekRace, { left, right, top, bottom }: RaceBox) {
  const highest = Math.max(race.aim, race.before?.[6] ?? 0, race.end ?? 0, race.total, 1000) * 1.06;
  const step = [500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000].find((size) => highest / size <= 4.2) ?? 1_000_000;
  const round = (value: number) => Math.round(value * 10) / 10;
  const x = (day: number) => round(left + ((day + 1) / 7) * (right - left));
  const y = (steps: number) => round(bottom - (steps / highest) * (bottom - top));
  const climb = (values: readonly number[]) => `M${left} ${bottom}${values.map((value, day) => `L${x(day)} ${y(value)}`).join('')}`;
  const levels = Array.from({ length: Math.floor(highest / step) + 1 }, (_, index) => index * step);
  const ahead = race.before ? race.run[race.today] >= race.before[race.today] : true;
  // Its name stands on the side of last week's line that this week leaves free.
  const named = race.before ? { day: ahead ? 4 : 2, y: ahead ? Math.min(y(race.before[4]) + 8, bottom - 22) : Math.max(y(race.before[2]) - 30, y(race.aim) + 26) } : null;
  return {
    x, y,
    levels: levels.map((value) => ({ value, y: y(value), labelled: Math.abs(y(value) - y(race.aim)) > 15 })),
    name: named ? { x: ahead ? x(named.day) + 12 : x(named.day) - 8, y: named.y, isRight: !ahead } : null,
    paths: {
      paper: levels.map((value) => `M0 ${y(value)}H${right + 8}`).join('') + Array.from({ length: 8 }, (_, day) => `M${day === 7 ? left : x(day)} ${top - 8}V${bottom}`).join(''),
      aim: `M0 ${y(race.aim)}H${right + 8}`,
      before: race.before ? climb(race.before) : '',
      /** This week up to a day, and what comes after it. */
      until: (day: number) => climb(race.run.slice(0, day + 1)),
      area: (day: number) => `${climb(race.run.slice(0, day + 1))}V${bottom}H${left}Z`,
      after: (day: number) => (day < race.today ? `M${race.run.slice(day).map((value, index) => `${x(day + index)} ${y(value)}`).join('L')}` : ''),
      ahead: race.end !== null ? `M${x(race.today)} ${y(race.total)}L${x(6)} ${y(race.end)}` : '',
    },
  };
}

/** The day under a finger, never one that is still to come. */
export const raceDay = (place: number, { left, right }: RaceBox, today: number) => Math.max(0, Math.min(today, Math.round(((place - left) / (right - left)) * 7 - 1)));

// ---- Thirty days ----

export interface StepMonth {
  keys: string[];
  /** 0 where it is not known, as a bar has to stand somewhere. */
  values: number[];
  /** A day, over the finished days that are known; over today alone on the first. */
  average: number;
  /** The weekday with the most steps; null until there are two weeks. */
  best: string | null;
}

export function stepMonth(days: StepDays, today: string): StepMonth {
  const keys = Array.from({ length: 30 }, (_, index) => addDays(today, index - 29));
  const known = keys.slice(0, -1).filter((key) => days[key] !== undefined);
  const counted = known.length ? known : [today];
  const byDay = new Map<string, number[]>();
  for (const key of known) byDay.set(weekdayOf(key), [...(byDay.get(weekdayOf(key)) ?? []), days[key]]);
  const means = [...byDay].map(([name, values]): [string, number] => [name, sum(values) / values.length]).sort((a, b) => b[1] - a[1]);
  return {
    keys,
    values: keys.map((key) => days[key] ?? 0),
    average: sum(counted.map((key) => days[key] ?? 0)) / counted.length,
    best: known.length >= 14 && means[0]?.[1] > 0 ? means[0][0] : null,
  };
}

export function monthHeadline({ keys, values, average, best }: StepMonth, goal: number, picked: number | null): Headline {
  if (picked === null) return { figure: formatNumber(average), unit: 'steps a day, 30 days', beside: best ? `${best} is your best day` : average ? 'your first weeks' : 'starts today' };
  const steps = values[picked];
  const isToday = picked === keys.length - 1;
  return {
    figure: formatNumber(steps),
    unit: isToday ? 'steps so far today' : `steps, ${weekdayOf(keys[picked])}, ${dated(keys[picked])}`,
    beside: steps >= goal ? 'goal reached' : `${formatNumber(goal - steps)} ${isToday ? 'to go' : 'short'}`,
  };
}

/** The three facts under the graph. */
export function stepFacts(days: StepDays, goal: number, today: string): Array<{ name: string; value: string; sub: string }> {
  const keys = Array.from({ length: 30 }, (_, index) => addDays(today, index - 29));
  const streak = walkStreak(days, goal, today);
  const most = keys.reduce((top, key) => ((days[key] ?? 0) > (days[top] ?? 0) ? key : top), today);
  const reached = keys.filter((key) => goal > 0 && (days[key] ?? 0) >= goal).length;
  const count = (value: number) => `${value} day${value === 1 ? '' : 's'}`;
  return [
    { name: 'Streak', value: count(streak), sub: !streak ? 'reach your goal' : (days[today] ?? 0) >= goal ? 'today included' : 'without today' },
    { name: 'Most in a day', value: formatNumber(days[most] ?? 0), sub: !days[most] ? 'so far' : most === today ? 'today' : dated(most) },
    { name: 'Goal reached', value: count(reached), sub: 'of the last 30' },
  ];
}

// ---- On a narrow phone ----

/** A card narrower than this has room for short words only, and a little sooner with large text. */
const NARROW = 310;
export const isNarrowCard = (width: number, fontScale: number) => width < NARROW * Math.min(1.15, Math.max(1, fontScale));
/** "2,500 behind" for "2,500 behind last week". */
export const shortBeside = (words: string, isNarrow: boolean) => (isNarrow ? words.replace(/( of| with)? last week$| than usual$/, '').replace(/^(\w+) is your best day$/, 'best on $1') : words);
/** "Wed, Dec 30" for "Wednesday, Dec 30". */
export const shortDay = (words: string, isNarrow: boolean) => (isNarrow ? words.replace(/^(\w{3})\w*day,/, '$1,') : words);

// ---- Words of a walk ----

/** "11:51" for a pace in seconds a km; a dash when there is none worth saying. */
export function paceClock(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '–';
  const whole = Math.round(secPerKm);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** What the day still needs, beside the steps of the walk that is being recorded. */
export const goalWord = (daySteps: number, goal: number) => (goal <= 0 ? '' : daySteps >= goal ? 'goal reached' : `${formatNumber(goal - daySteps)} to goal`);

/** "21 min", "1h 5m". */
export function minutesWord(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Walking time of a day, as a number and what it counts. */
export function walkTime(ms: number): { value: string; unit: string } {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? { value: String(minutes), unit: 'min' } : { value: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, unit: 'hours' };
}

const CLOSED = { phone: 'The phone closed the app.', person: 'The app was closed.', update: 'The app was updated.', crash: 'The app crashed.' } as const;

/** What happened to a walk that was still being recorded when the app went away, and what is left of it. */
export function keptWords(walk: { distanceM: number; movingMs: number; interruptedByReboot?: boolean; closedBy?: keyof typeof CLOSED | null }): string {
  const why = walk.interruptedByReboot ? 'The phone restarted.' : walk.closedBy ? CLOSED[walk.closedBy] : '';
  return `${why ? `${why} ` : ''}${(walk.distanceM / 1000).toFixed(2)} km and ${minutesWord(walk.movingMs)} are safe.`;
}
