/**
 * What the walkthrough says and shows. All numbers are made up; every claim is one the app keeps, and each
 * edition says only what is true on that phone. Free of React Native, so it runs under `node --test`.
 */
import type { Muscle } from '../body.ts';
import { THEIRS, pathOf } from './line.ts';
import type { Point } from './line.ts';
import type { Edition, PageId } from './record.ts';

// ---- The words above ----

export type Headline = readonly [first: string, second: string, note: string];

const HEADLINES: Record<PageId, Headline> = {
  goal: ['Tick a goal.', 'Your line moves.', 'Done lifts it. A miss pulls it down.'],
  gym: ['Log a set.', 'See what it trained.', 'Tap a set, or any muscle.'],
  food: ['Food and water', 'fill up as you go.', 'The usual is one tap.'],
  walk: ['Go for a walk.', 'It draws the way.', 'Screen off, no internet, no problem.'],
  days: ['See which days', 'go best.', 'Every square is a day. Tap one.'],
  friends: ['Friends see your line,', 'never your goals.', 'And only when you both turn it on.'],
  rest: ['And the rest,', 'when you want it.', ''],
  truth: ['Some of it never', 'leaves your phone.', 'Turn the internet off and see.'],
  start: ['Now start', 'your own line.', 'Pick a few. Change them any time.'],
};
const NO_INTERNET: Headline = ['No internet?', 'Keep going.', 'Chats and new goals have to wait.'];
const NO_ACCOUNT: Headline = ['All of it stays', 'on your phone.', 'An account adds more, when you want it.'];

export function headlineOf(page: PageId, { hasAccount, hasInternet }: { hasAccount: boolean; hasInternet: boolean }): Headline {
  if (page === 'truth' && !hasAccount) return NO_ACCOUNT;
  return page === 'truth' && !hasInternet ? NO_INTERNET : HEADLINES[page];
}

// ---- Gym ----

interface Lift {
  name: string;
  load: string;
  main: readonly Muscle[];
  helping: readonly Muscle[];
}

/** An exercise for every muscle in front; the muscle that is tapped chooses it. */
export const LIFTS: Partial<Record<Muscle, Lift>> = {
  chest: { name: 'Bench press', load: '60 kg × 9', main: ['chest'], helping: ['triceps', 'front-delts'] },
  'front-delts': { name: 'Shoulder press', load: '30 kg × 10', main: ['front-delts'], helping: ['triceps'] },
  biceps: { name: 'Dumbbell curl', load: '12 kg × 12', main: ['biceps'], helping: ['forearm'] },
  triceps: { name: 'Pushdown', load: '25 kg × 12', main: ['triceps'], helping: [] },
  abs: { name: 'Cable crunch', load: '35 kg × 15', main: ['abs'], helping: ['obliques'] },
  obliques: { name: 'Russian twist', load: '8 kg × 20', main: ['obliques'], helping: ['abs'] },
  trapezius: { name: 'Shrug', load: '24 kg × 12', main: ['trapezius'], helping: ['forearm'] },
  quadriceps: { name: 'Front squat', load: '50 kg × 8', main: ['quadriceps'], helping: ['adductors', 'abs'] },
  adductors: { name: 'Hip adductor', load: '45 kg × 12', main: ['adductors'], helping: [] },
  calves: { name: 'Calf raise', load: '60 kg × 15', main: ['calves'], helping: [] },
  forearm: { name: 'Hammer curl', load: '14 kg × 10', main: ['biceps', 'forearm'], helping: [] },
};
export const SETS = [1, 2, 3] as const;
export type Sets = Partial<Record<Muscle, number>>;

/** Tapping the last set that is done takes it back. */
export const tappedSet = (done: number, set: number) => (done === set ? set - 1 : set);

/** How strongly each muscle is lit, from 0 to 1: a main muscle gets the whole set, a helping one half. */
export function litBy(sets: Sets): Map<Muscle, number> {
  const load = new Map<Muscle, number>();
  const add = (muscles: readonly Muscle[], amount: number) => muscles.forEach((muscle) => load.set(muscle, (load.get(muscle) ?? 0) + amount));
  for (const [muscle, count] of Object.entries(sets)) {
    const lift = LIFTS[muscle as Muscle];
    if (!lift || !count) continue;
    add(lift.main, count);
    add(lift.helping, count / 2);
  }
  return new Map([...load].map(([muscle, count]) => [muscle, Math.min(1, 0.22 + 0.27 * count)]));
}

// ---- Food and water ----

export const WATER = { from: 1000, glass: 250, goal: 2500 } as const;
export const drunk = (amount: number) => (amount >= WATER.goal ? WATER.from : amount + WATER.glass);
/** What is left of the day, how full that is, and what stands ready. The last has nothing left. */
export const MEALS = [
  { left: '870 kcal left', level: 0.54, next: 'Lentil rice, 320' },
  { left: '550 kcal left', level: 0.71, next: 'Yoghurt, 180' },
  { left: '370 kcal left', level: 0.81, next: 'Soup, 370' },
  { left: 'Nothing left', level: 1, next: '1,900 eaten' },
] as const;

// ---- Days ----

export const WEEKS = 10;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const LONG_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** How well each weekday goes; Tuesday goes best. */
export const HABIT = [0.62, 0.95, 0.74, 0.8, 0.5, 0.58, 0.42] as const;
const DONE = [1, 3, 4, 5, 6];
/** The last squares are still to come. */
export const isToCome = (week: number, day: number) => week === WEEKS - 1 && day > 5;

export function levelOf(week: number, day: number): 0 | 1 | 2 | 3 | 4 {
  const noise = Math.sin((week * 7 + day + 3) * 12.9898) * 43758.5453;
  const score = HABIT[day] * 0.75 + (noise - Math.floor(noise)) * 0.42 + week * 0.018 - 0.1;
  return score < 0.36 ? 0 : score < 0.52 ? 1 : score < 0.68 ? 2 : score < 0.86 ? 3 : 4;
}

export interface Day {
  week: number;
  day: number;
}

/** The square at a place on the grid, whose squares are `size` from one to the next. */
export function dayAt(x: number, y: number, size: number): Day | null {
  const [week, day] = [Math.floor(x / size), Math.floor(y / size)];
  return week < 0 || day < 0 || week >= WEEKS || day > 6 || isToCome(week, day) ? null : { week, day };
}

export function dayWords({ week, day }: Day): { title: string; text: string } {
  const date = new Date(2026, 9, 26 + week * 7 + day);
  return { title: `${WEEKDAYS[day]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`, text: `${DONE[levelOf(week, day)]} of 6 goals done` };
}

// ---- Friends ----

export const TALK = [
  { plain: 'Two goals and I pass you', locked: 'mQ7xLp2V9dZc4Rk' },
  { plain: 'Not today', locked: 'h3Kf9s' },
] as const;
export const RIVAL = pathOf(THEIRS);

// ---- What leaves the phone ----

export type Icon = 'lock' | 'walk' | 'line' | 'spark' | 'list' | 'vault' | 'phone' | 'folder' | 'people';

export interface Fact {
  icon: Icon;
  name: string;
  text: string;
}

export interface Truth {
  above: string;
  below: string;
  /** Two rows of two over the line. */
  over: readonly Fact[];
  under: readonly Fact[];
  /** The one that goes below when the internet is off, in the second row on the left. */
  moving: { on: Fact; off: Fact } | null;
}

const VAULT: Fact = { icon: 'vault', name: 'Vault', text: 'No copy, so keep the originals' };
const SCREEN_TIME: Fact = { icon: 'phone', name: 'Screen time', text: 'Which apps, how long' };
const CHATS: Fact = { icon: 'lock', name: 'Chats, calls', text: 'Locked to the people in them' };

export function truthOf({ isAndroid, hasAccount }: Edition, hasInternet: boolean): Truth {
  const under = isAndroid ? [VAULT, SCREEN_TIME] : [VAULT];
  if (!hasAccount) {
    return {
      above: 'With an account',
      below: 'Stays on this phone',
      over: [
        { icon: 'people', name: 'Friends', text: 'They see your line, if you both say yes' },
        CHATS,
        { icon: 'folder', name: 'Documents', text: 'PDF, Word, books' },
        { icon: 'line', name: 'Any device', text: 'Your line on a computer too' },
      ],
      under: [...under, { icon: 'list', name: 'Goals, logs', text: 'Save a copy in Profile' }],
      moving: null,
    };
  }
  return {
    above: hasInternet ? 'Leaves this phone' : 'Waits for internet',
    below: hasInternet ? 'Never leaves' : 'Still works',
    over: [
      CHATS,
      isAndroid ? { icon: 'walk', name: 'Weekly steps', text: 'Seen by everyone. You can hide.' } : { icon: 'line', name: 'Your line', text: 'Friends, if you both say yes' },
      { icon: 'spark', name: 'Assistant', text: 'Goes to the AI you connect' },
    ],
    under,
    moving: {
      on: { icon: 'list', name: 'Goals, logs', text: 'Our server keeps and can read them' },
      off: { icon: 'list', name: 'Your logs', text: 'Ticks, sets, food. Sent later.' },
    },
  };
}

// ---- The walk: a made-up town, whose crossings bend. Nothing real, and nothing is loaded for it. ----

const TOWN = { top: -270, bottom: 700 } as const;
const along = (points: readonly Point[]) => `M${points.map(([x, y]) => `${x} ${y}`).join('L')}`;
/** A street that rises to the right, by its height at x = 0. */
const across = (height: number) => `M-170 ${(height + 46).toFixed(1)}L560 ${(height - 151).toFixed(1)}`;
const down = (bottom: number, top: number, bends: readonly Point[]) => along([[bottom, TOWN.bottom], ...bends, [top, TOWN.top]]);

export const MAP = {
  box: { x: -170, y: -270, width: 730, height: 960 },
  streets: [
    ...[-136, -28, 80, 188, 296, 404, 512, 620, 728].map(across),
    down(-96, -100, [[-108, 540], [-90, 400], [-104, 250], [-88, 90]]),
    down(6, -2, [[18, 520], [0, 404], [14, 290], [-4, 180], [10, 40]]),
    down(112, 100, [[100, 490], [92, 379.2], [110, 266.3], [98, 160], [112, 50]]),
    down(196, 204, [[212, 460], [206, 348.4], [188, 245.2], [202, 130], [190, 20]]),
    down(292, 310, [[280, 440], [276, 329.5], [292, 217], [308, 104.8], [296, -10]]),
    down(384, 390, [[398, 410], [384, 300], [400, 190], [386, 80], [402, -30]]),
    down(492, 484, [[480, 390], [494, 270], [482, 150], [496, 40]]),
  ].join(''),
  lanes: [
    ...[-82, 26, 134, 242, 350, 458, 566].map(across),
    down(-46, -50, [[-52, 420], [-40, 250]]),
    down(60, 50, [[54, 410], [46, 280], [56, 150]]),
    down(154, 148, [[156, 400], [150, 260], [156, 100]]),
    down(244, 246, [[246, 380], [238, 230], [252, 120]]),
    down(340, 344, [[330, 400], [342, 240], [350, 90]]),
  ].join(''),
  park: `${along([[216, 334], [271, 319], [287, 219], [300, 126], [204, 142], [196, 244]])}Z`,
  river: 'M-170 596C-60 520 40 566 120 520S300 486 370 430S480 396 560 306',
} as const;
/** What the app would say of such a walk at 70 kg. */
export const WALK_FACTS = [['1.72', 'km'], ['21:04', 'time'], ['~60', 'kcal']] as const;
