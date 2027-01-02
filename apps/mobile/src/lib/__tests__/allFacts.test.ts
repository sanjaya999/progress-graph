import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MomentumPoint, SocialPerson, StepBoard, WorkoutVariation } from '@progress-graph/core';

import type { ServerCheckIn, ServerGoal, ServerReminder, ServerWorkout } from '../api';
import type { DayStats } from '../screenTime';
import type { WalkRecord } from '../walk/types';

const { addDays } = await import('@progress-graph/core');
const { boardFact, chatsFact, columns, filesFact, foodFact, gymFact, mapPaths, monthFact, reminderFact, screenFact, stand, stepsFact, vaultFact, weekSteps } = await import('../allFacts.ts');

// A Wednesday: Push, Pull, Legs from Monday, so today is Legs.
const today = '2026-12-09';
const rest = { label: '', isRest: true };
const PPL = [rest, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' }, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' }];

// ---- Gym ----

const machine = { exerciseId: 'squat', exerciseName: 'Squat', muscleGroup: 'legs', equipment: 'barbell', sets: 3, warmupSets: 0 };
const legs = { id: 'legs', split: 'Legs', name: 'Legs', position: 0, isDefault: true, exercises: [machine] } as unknown as WorkoutVariation;
const workout = (dateKey: string, title: string, sets: number) =>
  ({
    id: `${dateKey} ${title}`, dateKey, title, createdAt: `${dateKey}T10:00:00Z`, variationId: title === 'Legs' ? 'legs' : null, totalVolumeKg: 100, workingSetsCount: sets,
    sets: Array.from({ length: sets }, (_, index) => ({ ...machine, id: `${index}`, setNumber: index + 1, isWarmup: false, weightKg: 100, reps: 5, rpe: null })),
  }) as unknown as ServerWorkout;
const gym = (workouts: ServerWorkout[], more: Partial<Parameters<typeof gymFact>[0]> = {}) => gymFact({ schedule: PPL, workouts, variations: [legs], local: null, today, ...more });

test('gym: the split of today and the week so far', () => {
  const fact = gym([workout('2026-12-07', 'Push', 9)]);
  assert.deepEqual([fact.big, fact.sub], ['Legs', 'today']);
  assert.deepEqual(fact.week, ['done', 'open', 'open', 'open', 'open', 'open', 'rest']);
  assert.match(fact.color ?? '', /^#/);
});

test('gym: counts the sets of a workout that runs, and says when it is over', () => {
  const going = gym([workout(today, 'Legs', 2)]);
  assert.deepEqual([going.sub, going.week[2]], ['2/3 sets', 'going']);
  const all = gym([workout(today, 'Legs', 3)]);
  assert.deepEqual([all.sub, all.week[2]], ['done today', 'done']);
  const ended = gym([workout(today, 'Legs', 2)], { local: { split: null, variationId: null, edits: {}, extra: {}, endedAt: 5 } });
  assert.deepEqual([ended.sub, ended.week[2]], ['done today', 'done']);
});

test('gym: a rest day, trained or not, and no plan at all', () => {
  const sunday = '2026-12-13';
  assert.deepEqual([gym([], { today: sunday }).big, gym([], { today: sunday }).color], ['Rest', null]);
  assert.deepEqual(gym([workout(sunday, 'Legs', 3)], { today: sunday }).big, 'Legs');
  const fresh = gymFact({ schedule: null, workouts: [], variations: [], local: null, today });
  assert.deepEqual([fresh.big, fresh.week.length], ['No plan', 0]);
});

// ---- Food, steps, score ----

test('nutrition: what is left or over, in whole calories', () => {
  assert.deepEqual(foodFact(1030, 1900), { big: '870', sub: 'kcal left', over: false, level: 1030 / 1900 });
  assert.deepEqual(foodFact(2100.4, 1900), { big: '200', sub: 'kcal over', over: true, level: 1 });
});

test('walk: the larger of the counters for each day, and nothing for a day nobody counted', () => {
  const week = weekSteps({ today, walks: [], health: new Map([[today, { steps: 5000, distanceM: 3000 }]]), sensor: { [today]: 5420, [addDays(today, -1)]: 6300 } });
  assert.deepEqual(week, [null, 6300, 5420, null, null, null, null], 'from Monday to Sunday, like the Walk page');
  const own = weekSteps({ today, walks: [{ dateKey: today, steps: 900, distanceM: 700, deletedAt: null, source: 'app', movingMs: 600_000 } as unknown as WalkRecord], health: null, sensor: null });
  assert.equal(own[2], 900);
  const sunday = weekSteps({ today: '2026-12-13', walks: [], health: null, sensor: { '2026-12-13': 7, '2026-12-07': 1, '2026-12-06': 9 } });
  assert.deepEqual(sunday, [1, null, null, null, null, null, 7]);
});

test('walk: how far the goal is, and no invented zero', () => {
  assert.deepEqual(stepsFact(5420, 8000, true), { big: '5,420 steps', sub: '2,580 to go' });
  assert.deepEqual(stepsFact(8100, 8000, true).sub, 'goal reached');
  assert.deepEqual(stepsFact(1, 8000, true).big, '1 step');
  assert.deepEqual(stepsFact(null, 8000, true).big, '0 steps');
  assert.deepEqual(stepsFact(null, 8000, false).big, 'No steps yet');
});

const point = (completionRate: number | null) => ({ completionRate }) as MomentumPoint;
test('analytics: the average of the last 30 days that were scored', () => {
  assert.equal(monthFact([...Array.from({ length: 60 }, () => point(0)), ...Array.from({ length: 29 }, () => point(84)), point(null)]).big, '84%');
  assert.deepEqual(monthFact([point(null)]), { big: 'No score', sub: 'answer a goal first' });
});

test('analytics: the small map has the same days in the same levels', () => {
  const cells = Array.from({ length: 90 }, (_, index) => ({ dateKey: addDays(today, index - 89), level: index % 5 })) as unknown as Parameters<typeof mapPaths>[0];
  const { levels, width, height } = mapPaths(cells, 15);
  assert.deepEqual(levels.map((path) => path.split('M').length - 1), [18, 18, 18, 18, 18]);
  assert.ok(width > 13 * 15 - 3 && width < 14 * 15);
  assert.ok(height > 100 && height < 105);
  assert.equal(mapPaths([], 15).levels.join(''), '');
});

// ---- Screen time ----

const HOUR = 3_600_000;
const day = (index: number, totalMs: number, hasData = true) => ({ range: { start: index * 24 * HOUR, end: (index + 1) * 24 * HOUR }, totalMs, hasData }) as DayStats;
test('screen time: today against yesterday up to the same hour', () => {
  const now = 7 * 24 * HOUR + 12 * HOUR;
  const visits = [{ app: 'a', start: 6 * 24 * HOUR + 9 * HOUR, end: 6 * 24 * HOUR + 11 * HOUR }, { app: 'a', start: 6 * 24 * HOUR + 20 * HOUR, end: 6 * 24 * HOUR + 23 * HOUR }];
  const days = [...Array.from({ length: 7 }, (_, index) => day(index, 5 * HOUR, index > 2)), day(7, 96 * 60_000)];
  assert.deepEqual(screenFact({ visits }, days, now), { big: '1h 36m', sub: '24 min less today', week: [null, null, 5 * HOUR, 5 * HOUR, 5 * HOUR, 5 * HOUR, 96 * 60_000] });
  const more = screenFact({ visits }, [day(6, 5 * HOUR), day(7, 4 * HOUR)], now);
  assert.equal(more.sub, '2h 0m more today');
  assert.equal(screenFact({ visits }, [day(6, 0, false), day(7, 60_000)], now).sub, 'today');
  assert.equal(screenFact({ visits }, [day(6, 5 * HOUR), day(7, 2 * HOUR)], now).sub, 'same as yesterday');
});

// ---- People ----

test('chats: new messages first, then friends who asked', () => {
  const chat = (unread: number, muted = false) => ({ unread, muted });
  assert.deepEqual(chatsFact([chat(2), chat(0), chat(9, true)], 1), { big: '2 new', sub: 'messages' });
  assert.deepEqual(chatsFact([chat(1)], 0).sub, 'message');
  assert.deepEqual(chatsFact([chat(0)], 1), { big: '1 new', sub: 'friend request' });
  assert.deepEqual(chatsFact([chat(0)], 0).big, 'No new');
  assert.deepEqual(chatsFact([], 0).big, 'Say hi');
});

const board = (ranks: number[], joined = true): StepBoard => ({ joined, thisWeek: ranks.map((rank, index) => ({ rank, steps: 100, person: { id: `p${index}` } as SocialPerson })), lastWeek: [] });
test('leaderboard: my place among friends, or how to have one', () => {
  assert.deepEqual(boardFact(board([1, 2, 3]), 'p2'), { big: '3rd', sub: 'this week', rank: 3, players: 3 });
  assert.equal(boardFact(board([1]), 'p0').big, 'Just you');
  assert.equal(boardFact(board([], false), 'p0').big, 'Join in');
  assert.deepEqual(stand(3, 3).map(({ place, mine }) => [place, mine]), [[2, false], [1, false], [3, true]]);
  assert.deepEqual(stand(7, 9).map(({ place, mine }) => [place, mine]), [[2, false], [1, false], [7, true]]);
  assert.deepEqual(stand(1, 2).map(({ place, mine }) => [place, mine]), [[2, false], [1, true]]);
});

// ---- Private and help ----

test('vault and documents: how many, and never what', () => {
  assert.deepEqual(vaultFact({ open: false, photos: 38, used: true }), { big: 'Locked', sub: '38 photos' });
  assert.deepEqual(vaultFact({ open: true, photos: 0, used: true }), { big: 'Open', sub: 'only on this phone' });
  assert.equal(vaultFact({ open: false, photos: 0, used: false }).big, 'Empty');
  const folder = (parentId: string | null) => ({ parentId }) as Parameters<typeof filesFact>[0]['folders'][number];
  const files = (count: number) => Array.from({ length: count }, () => ({}) as Parameters<typeof filesFact>[0]['documents'][number]);
  assert.deepEqual(filesFact({ documents: files(12), folders: [] }), { big: '12', sub: 'files' });
  assert.deepEqual(filesFact({ documents: files(1), folders: [folder(null), folder('a')] }), { big: '1', sub: 'file, 1 folder' });
  assert.deepEqual(filesFact({ documents: [], folders: [folder(null)] }), { big: '1', sub: 'folder' });
  assert.equal(filesFact({ documents: [], folders: [] }).big, 'None yet');
});

const goal = { id: 'plants', title: 'Water the plants', cadence: 'daily', archivedAt: null, onDate: null } as unknown as ServerGoal;
const reminder = (more: Partial<ServerReminder> = {}) =>
  ({ id: 'r', title: 'Water the plants', channel: 'goal', goalId: 'plants', timeOfDay: '21:00', daysOfWeek: [], enabled: true, message: null, ...more }) as ServerReminder;
const nine = new Date(2026, 11, 9, 9, 0);
test('reminders: the next one that will come', () => {
  const open = { goals: [goal], checkIns: [] };
  assert.deepEqual(reminderFact([reminder()], open, today, nine), { big: '9:00 PM', sub: 'Water the plants' });
  assert.deepEqual(reminderFact([reminder({ timeOfDay: '07:30' })], open, today, nine), { big: '7:30 AM', sub: 'Tomorrow, Water the plants' });
  const done = { goals: [goal], checkIns: [{ goalId: 'plants', periodKey: today, status: 'done' } as ServerCheckIn] };
  assert.equal(reminderFact([reminder()], done, today, nine).sub, 'Tomorrow, Water the plants');
  assert.equal(reminderFact([reminder({ enabled: false })], open, today, nine).big, 'All quiet');
  assert.equal(reminderFact([], open, today, nine).big, 'None yet');
});

test('reminders: a one-day goal of a later day is not in today’s list, and still counts', () => {
  const later = reminder({ goalId: 'dentist', title: 'Dentist', dateKey: addDays(today, 2), timeOfDay: '09:30' });
  assert.deepEqual(reminderFact([later], { goals: [], checkIns: [] }, today, nine), { big: '9:30 AM', sub: 'Fri, Dentist' });
});

// ---- Columns ----

test('columns: one for each known day, today apart, never higher than the card', () => {
  const { before, today: last } = columns([100, null, 0, 50, 400], 200, { width: 150, height: 76 });
  assert.equal(before.split('M').length - 1, 2);
  assert.match(last, /V5\.0q/);
  assert.match(columns([100, 50, null], 200, { width: 150, height: 76 }, 0).today, /^M0\.0 /);
  assert.deepEqual(columns([null, null], 0, { width: 150, height: 76 }), { before: '', today: '' });
});
