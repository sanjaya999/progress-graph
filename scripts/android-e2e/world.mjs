// The made-up world the page scripts run in: one person, half a year of answers, workouts and meals, and
// a server on the runner that answers like the real one. Nothing here belongs to anybody.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import { deterministicUuid, findStarterExercise, insertAll, localRequest, tables, wipeLocalData, write } from './backend.mjs';
import { SCHEDULE, random, table, workouts } from './life.mjs';

export const user = { id: 'river', name: 'Ari', email: 'ari@example.invalid', avatarUrl: null, createdAt: '2026-01-01T08:00:00.000Z' };
const token = randomBytes(32).toString('hex');

const DAY = 86_400_000;
export const dayKey = (offset) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
export const today = () => dayKey(0);

// The index of the approved picture, day by day, and its ghost. Yesterday is 634, so that the
// answers below bring today to 658.
const YOU = [108, 121, 116, 131, 144, 138, 130, 150, 172, 194, 187, 212, 239, 265, 258, 285, 313, 341, 331, 360, 390, 420, 451, 440, 472, 509, 547, 586, 634];
const GHOST = [118, 138, 159, 177, 171, 192, 214, 232, 226, 243, 259, 252, 268, 285, 301, 293, 306, 322, 337, 329, 341, 355, 368, 360, 349, 363, 377, 390, 401, 412];

/** What a day added, for a run of days that gained `total` with some days down. */
function walk(days, total, seed) {
  const next = random(seed);
  const raw = Array.from({ length: days }, () => (0.5 + next()) * (next() < 0.24 ? -0.5 : 1));
  const scale = total / raw.reduce((sum, value) => sum + value, 0);
  return raw.map((value) => Math.round(value * scale));
}
const gains = (series) => series.map((value, index) => value - (index ? series[index - 1] : 100));

const SCORE = { done: 1, semi_done: 0, not_done: -1 };
/** An answer for each goal so that the day adds exactly `gain`, with as many Done as it allows. */
function answersFor(goals, gain, next) {
  const order = goals.map((goal) => [next(), goal]).sort((a, b) => a[0] - b[0]).map(([, goal]) => goal);
  const left = order.map((_, index) => order.slice(index).reduce((sum, goal) => sum + goal.weight, 0));
  const found = [];
  const search = (index, missing) => {
    if (index === order.length) return missing === 0;
    if (Math.abs(missing) > left[index]) return false;
    for (const status of ['done', 'semi_done', 'not_done']) {
      found[index] = status;
      if (search(index + 1, missing - SCORE[status] * order[index].weight)) return true;
    }
    return false;
  };
  if (!search(0, gain)) throw new Error(`No answers add ${gain}`);
  return order.map((goal, index) => ({ goal, status: found[index] }));
}

// Given up yesterday: small enough that the other goals' answers can add any number.
const GIVEN_UP = [['Morning tea', 1], ['Cold shower', 3]];
const GOALS = [
  ['No phone after 10 PM', 8, null],
  ['Vocabulary cards', 5, null],
  ['Water the plants', 5, null],
  ['Read 20 pages', 8, 'done'],
  ['Mock exam', 8, 'done'],
  ['Long run', 8, 'done'],
  ['Journal', 2, 'semi_done'],
  ['Morning stretch', 5, 'not_done'],
  ['Call family', 5, 'done', 'weekly'],
];

const id = (name) => deterministicUuid(`today-${name}`);
const COLLECTIONS = [['Feel better', '#3F7D5C'], ['Language study', '#6B5B95']];
const IN = {
  'No phone after 10 PM': 'Feel better', 'Morning stretch': 'Feel better', 'Long run': 'Feel better', 'Cold shower': 'Feel better', 'Book the dentist': 'Feel better',
  'Vocabulary cards': 'Language study', 'Read 20 pages': 'Language study', 'Mock exam': 'Language study', 'Finish a book': 'Language study',
};
const collectionOf = (title) => (IN[title] ? id(IN[title]) : null);
const at = (offset, clock = '12:00:00') => `${dayKey(offset)}T${clock}.000Z`;
/** ISO week of a day, such as 2026-W53. */
function weekKey(offset) {
  const date = new Date(at(offset));
  const thursday = new Date(date.getTime() + (4 - (date.getUTCDay() || 7)) * DAY);
  const start = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return `${thursday.getUTCFullYear()}-W${String(Math.floor((thursday.getTime() - start) / (7 * DAY)) + 1).padStart(2, '0')}`;
}

/** Goals that began `history.length` days ago and added `history[i]` on each of those days, then today's answers. */
function lived(rows, history, seed = 7) {
  const sinceMonday = (new Date(at(0)).getUTCDay() + 6) % 7;
  const goals = rows.map(([title, weight, , cadence = 'daily'], index) => ({
    id: id(title), collectionId: collectionOf(title), title, category: 'General', description: null, cadence, weight, sortOrder: index,
    // A weekly goal scores once a week; this one starts this week, so that the days before stay exact.
    createdAt: at(cadence === 'weekly' ? -sinceMonday : -history.length, '00:00:00'), archivedAt: null, onDate: null,
  }));
  const checkIn = (goal, periodKey, status, when) => ({ id: id(`${goal.id} ${periodKey}`), goalId: goal.id, periodKey, status, note: null, createdAt: when, updatedAt: when });
  const old = history.length ? GIVEN_UP.map(([title, weight]) => ({ ...goals[0], id: id(title), title, weight, sortOrder: 99, archivedAt: at(-1) })) : [];
  const daily = [...goals.filter((goal) => goal.cadence === 'daily'), ...old];
  const next = random(seed);
  const checkIns = history.flatMap((gain, index) => {
    const offset = index - history.length;
    return answersFor(daily, gain, next).map(({ goal, status }) => checkIn(goal, dayKey(offset), status, at(offset)));
  });
  rows.forEach(([, , status], index) => {
    const goal = goals[index];
    if (status) checkIns.push(checkIn(goal, goal.cadence === 'weekly' ? weekKey(0) : dayKey(0), status, at(0, '00:00:01')));
  });
  return { goals: [...goals, ...old], checkIns };
}

/** The goals of the Plans picture: title, weight, cadence or a day from today, and its answer in the period that runs. */
const PLANNED = [
  ['Read 20 pages', 8, 'daily', 'done'], ['No phone after 10 PM', 8, 'daily', 'done'], ['Vocabulary cards', 5, 'daily', 'done'], ['Morning stretch', 5, 'daily', null], ['Journal', 2, 'daily', null],
  ['Mock exam', 8, 'weekly', 'done'], ['Long run', 8, 'weekly', 'done'], ['Call family', 5, 'weekly', null],
  ['Finish a book', 5, 'monthly', 'done'], ['Deep clean', 5, 'monthly', 'done'],
  ['Water the plants', 5, 0, 'done'], ['Buy a birthday present', 5, 0, null], ['Book the dentist', 8, 1, null],
  ['Send the signed form', 5, -1, 'done'], ['Renew the library card', 2, -3, null],
];
function planned() {
  const began = at(0, '00:00:00');
  const goals = [...PLANNED, ['Cold shower', 5, 'daily', null]].map(([title, weight, when], index) => ({
    id: id(title), collectionId: collectionOf(title), title, category: 'General', description: null, weight, sortOrder: index,
    ...(typeof when === 'number' ? { cadence: 'daily', onDate: dayKey(when), createdAt: at(when), archivedAt: at(when) } : { cadence: when, onDate: null, createdAt: began, archivedAt: title === 'Cold shower' ? at(0, '00:00:02') : null }),
  }));
  const checkIns = PLANNED.flatMap(([title, , when, status]) => {
    if (!status) return [];
    const periodKey = when === 'weekly' ? weekKey(0) : when === 'monthly' ? dayKey(0).slice(0, 7) : dayKey(typeof when === 'number' ? when : 0);
    return [{ id: id(`answer ${title}`), goalId: id(title), periodKey, status, note: null, createdAt: began, updatedAt: began }];
  });
  return { goals, checkIns };
}

const fresh = (rows) => rows.map(([title, weight, , cadence]) => [title, weight, null, cadence]);
const HISTORY = () => [...walk(90, 610, 4), ...walk(30, 190, 5), ...gains(GHOST), ...gains(YOU)];
const WORLDS = {
  /** The approved picture: 658, three goals left. */
  full: () => lived(GOALS, HISTORY()),
  /** The same person before the first answer of the day. */
  morning: () => lived(fresh(GOALS), HISTORY()),
  /** Plans as in its picture: every kind of goal, some of them over. */
  plans: planned,
  /** Somebody who just came: nothing anywhere. */
  empty: () => ({ goals: [], checkIns: [] }),
  firstDay: () => lived(GOALS.slice(0, 8), []),
  /** Everything given up 40 days ago: a past, and nothing scored since. */
  stopped: () => {
    const { goals, checkIns } = lived(GOALS.slice(0, 8), HISTORY());
    return { goals: goals.map((goal) => ({ ...goal, archivedAt: at(-40) })), checkIns: checkIns.filter(({ periodKey }) => periodKey <= dayKey(-40)) };
  },
  below: () => lived(GOALS, [...walk(30, 120, 9), ...walk(29, -95, 11).map((gain) => Math.max(-40, gain))]),
  huge: () => lived(Array.from({ length: 12 }, (_, index) => [`Habit number ${index + 1}`, 10, index < 3 ? null : 'done']), Array.from({ length: 119 }, (_, index) => (index % 9 === 4 ? 40 : 110))),
};

const REMINDERS = [['Water the plants', '21:00'], ['Read 20 pages', '22:00', 'plans'], ['Morning stretch', '07:00', 'plans'], ['Book the dentist', '09:30', 'plans']];

/** The week's plan with today as a rest day, or none at all. */
const PLANS = { rest: () => SCHEDULE.map((day, weekday) => (weekday === new Date().getUTCDay() ? { label: '', isRest: true } : day)), none: () => null };

/** What was written on the days before: how long ago, the reflection, and what for they were grateful. More than the server sends at once. */
export const WRITTEN = [
  [1, 'Slept badly, still read my pages.'], [3, 'Too much on the list for a Monday.', 'Soup from the neighbours'], [6, 'Left the phone in the kitchen. It works.'],
  [12, 'Long run in the rain. Worth it.'], [13, 'Mock exam went better than I thought.'], [16, '', 'A quiet morning'], [19, 'Cards on the train, both ways.'], [22, 'Skipped the run, walked instead.'],
  [26, 'Short day, short list.'], [30, 'Water, plants, sleep. That was it.'], [33, 'Two chapters in one evening.'], [37, 'Called home.'], [41, 'Started over after a bad week.'], [45, 'The list fits on one page now.'],
  [58, 'Wrote everything down for once.'], [140, 'The first weeks are the hardest.'],
];

/** Puts one of the worlds on the server in place of what was there. Gym and food are the same in all but `empty`. `written` is true for all of WRITTEN, or the days ago to keep of it. */
export async function setWorld(name, { note, gratitude, plan, written } = {}) {
  const { goals, checkIns } = WORLDS[name]();
  const days = { id, dayKey, at, exercise: findStarterExercise };
  await wipeLocalData();
  await write(async (db) => {
    await insertAll(db, tables.goals, goals);
    await insertAll(db, tables.checkIns, checkIns);
    await insertAll(db, tables.waterLogs, [1, 2, 3, 4].map((glass) => ({ id: id(`glass ${glass}`), dateKey: dayKey(0), amountMl: 250, createdAt: at(0, `00:00:0${glass}`) })));
    await insertAll(db, tables.targets, [{ calories: 1900, protein: 140, carbs: 210, fat: 60, waterMl: 2500, updatedAt: at(-30) }]);
    await insertAll(db, tables.calorieLogs, [['breakfast', 'Oats and banana', 420], ['lunch', 'Rice and lentils', 610]].map(([mealType, dish, calories]) => ({ id: id(dish), dateKey: dayKey(0), mealType, name: dish, calories, protein: 20, carbs: 70, fat: 9, createdAt: at(0, '00:00:05') })));
    if (name !== 'empty') {
      await insertAll(db, tables.collections, COLLECTIONS.map(([title, color], index) => ({ id: id(title), name: title, description: null, color, startDate: dayKey(-34), targetDate: dayKey(60), createdAt: at(-34, `12:00:0${index}`), archivedAt: null })));
      await insertAll(db, tables.preferences, [{ gymEnabled: true, nutritionEnabled: true, weightUnit: 'kg', workoutSchedule: plan ? PLANS[plan]() : SCHEDULE, timeZone: 'UTC', documentsEnabled: false }]);
      const gym = workouts(days);
      await insertAll(db, tables.variations, gym.variations);
      await insertAll(db, tables.sessions, gym.sessions);
      await insertAll(db, tables.sets, gym.sets);
      const eaten = table(days);
      await insertAll(db, tables.calorieLogs, eaten.logs);
      await insertAll(db, tables.waterLogs, eaten.water);
      await insertAll(db, tables.weightLogs, eaten.weights);
      await insertAll(db, tables.foods, eaten.foods);
      await insertAll(db, tables.meals, eaten.meals);
    }
    const reminded = REMINDERS.flatMap(([title, timeOfDay, only]) => {
      const goal = goals.find((one) => one.title === title);
      return goal && (!only || only === name) ? [{ goal, timeOfDay }] : [];
    });
    await insertAll(db, tables.reminders, reminded.map(({ goal, timeOfDay }) => ({
      id: id(`reminder ${goal.title}`), goalId: goal.id, title: goal.title, message: null, channel: 'goal', timeOfDay, daysOfWeek: [], enabled: true,
      lastDismissedDate: null, email: false, dateKey: goal.onDate, lastEmailedAt: null, createdAt: at(-20),
    })));
    if (written) await insertAll(db, tables.notes, WRITTEN.filter(([ago]) => written === true || written.includes(ago)).map(([ago, content, thanks]) => ({ id: id(`note ${ago}`), dateKey: dayKey(-ago), content, gratitude: thanks ?? null, updatedAt: at(-ago) })));
    if (note || gratitude) await insertAll(db, tables.notes, [{ id: id('note'), dateKey: dayKey(0), content: note ?? '', gratitude: gratitude ?? null, updatedAt: at(0) }]);
  });
}

/** What the server says now, past the phone. */
export const ask = (path, query = {}) => localRequest({ method: 'GET', path: `/api${path}`, query });

/** Everything the app asked, as [path, query], oldest first. */
export const reads = [];
/** Everything the app wrote, as [method, path, body or query], oldest first. */
export const writes = [];
export const wrote = (path, test = () => true) => writes.filter(([, at, input]) => at === path && test(input));

/** Milliseconds every answer waits, for what must not wait for the server. */
export const slow = { ms: 0 };
/** People who asked to be friends, once messages are set up. */
export const social = { profile: null, incoming: [], friends: [] };
/** What only the tiles of All ask for. Without them the server says, as an older one would, that it has none. */
export const extras = { board: null, documents: null, assistant: null };

function socialAnswer(method, path, input) {
  if (path === '/social/me') {
    if (method === 'PUT') social.profile = { ...input, id: user.id, bio: null, avatarUrl: null, publicKey: null, keyVersion: 0 };
    return { profile: social.profile, suggested: { username: 'ari', name: 'Ari', avatarUrl: null }, hasRecovery: Boolean(social.profile?.publicKey), badge: social.incoming.length };
  }
  if (path === '/social/keys') {
    Object.assign(social.profile, { publicKey: input.publicKey, keyVersion: 1 });
    return { version: 1, publicKey: input.publicKey };
  }
  if (path === '/social/links') return { links: [] };
  if (path === '/social/friends') return { friends: social.friends, incoming: social.incoming, outgoing: [] };
  if (path === '/social/step-board' && method === 'GET' && !input) return extras.board;
  if (path === '/social/conversations') return { conversations: [], hasMore: false };
  return null;
}

/** Who makes an account here, and what goes wrong: `fail` refuses a request, `lose` does it and never answers. Each gets (method, path, input). */
export const door = { google: false, fail: () => false, lose: () => false };

/** Answers a page's own script gives, asked first: `answer(method, path, query, input)`. */
export const extra = { answer: null };

async function answer(method, path, query, input) {
  const own = extra.answer?.(method, path, query, input);
  if (own) return own;
  if (path === '/auth/login' || path === '/auth/register') return { token, user };
  if (path === '/auth/me') return { user };
  if (path === '/auth/providers') return { googleEnabled: door.google };
  if (path === '/docs') return extras.documents;
  if (path === '/assistant/settings') return extras.assistant;
  if (path === '/assistant/conversations') return extras.assistant && { conversations: [] };
  if (path.startsWith('/social/')) return socialAnswer(method, path, input);
  return localRequest({ method, path: `/api${path}`, query, body: input });
}

export const server = createServer({ key: readFileSync('local.key'), cert: readFileSync('local.crt') }, async (req, res) => {
  const url = new URL(req.url, 'https://localhost');
  const path = url.pathname.replace(/^\/api/, '');
  const query = Object.fromEntries(url.searchParams);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  if (slow.ms) await new Promise((resolve) => setTimeout(resolve, slow.ms));
  if (req.method === 'GET') reads.push([path, query]);
  let status = 200;
  let data;
  try {
    if (door.fail(req.method, path, input)) throw Object.assign(new Error('Broken on purpose'), { status: 500 });
    data = await answer(req.method, path, query, input);
    if (!data) [status, data] = [404, { error: 'Unavailable' }];
    else if (req.method !== 'GET' && !path.startsWith('/auth/')) writes.push([req.method, path, input ?? query]);
  } catch (error) {
    [status, data] = [error.status ?? 500, { error: error.message }];
  }
  console.log('  >', req.method, path, status);
  if (door.lose(req.method, path, input)) return req.socket.destroy();
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
});
