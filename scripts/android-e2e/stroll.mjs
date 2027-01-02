// What the walk scripts share: made-up walks in Central Park, a public place, what the server keeps of
// them, friends who walk too, and a person who walks with the phone. None of it belongs to anybody.
import { check, connect, disconnect, isTab, page, restart, reveal, until, view } from './driver.mjs';
import * as phone from './phone.mjs';
import { extra, today, user } from './world.mjs';

const { APP, adb, find, has, kill, shell, sleep, tap } = phone;
const { encodeRoute } = await import(`${process.env.GITHUB_WORKSPACE}/apps/mobile/src/lib/walk/codec.ts`);

const DAY = 86_400_000;
const M = 1 / 111_195;
export const PARK = [40.7794, -73.9690];
/** A second public park, an ocean away. */
export const LONDON = [51.5073, -0.1657];
/** From metres east and north of a place to latitude and longitude. */
export const at = ([x, y], [lat, lng] = PARK) => [lat + y * M, lng + (x * M) / Math.cos((lat * Math.PI) / 180)];

// ---- The walks of the approved picture, on its invented streets ----

const P = (i, j) => [i * 116 + 62 * Math.sin(j * 0.42 + 0.6) + 24 * Math.sin(i * 0.9 + j * 0.5) - 700, -(j * 112 + 50 * Math.sin(i * 0.45 + 1.1) + 22 * Math.cos(j * 0.8 + i * 0.6) - 640)];
const go = (a, b, n, of) => Array.from({ length: n + 1 }, (_, k) => of(a + ((b - a) * k) / n));
const AVE = (a, b) => go(a, b, 24, (u) => [u, 1 + u * 0.66]);
const BANK = (a, b) => go(a, b, 24, (u) => [u, 10.7 + 0.9 * Math.sin(u * 0.55)]);
const POND = (a, b) => go(a, b, 24, (r) => [9.5 + 1.15 * Math.cos(r), 4 + 0.72 * Math.sin(r)]);
const PI = Math.PI;
const LAP = [[6, 5], [8, 5], [8, 6], [10, 6], [10, 9], [6, 9]];
const CORNER = [[3, 8], [3, 6], [4, 6], [4, 5], [6, 5]];
const LOOP = [[8, 8], [8, 5], ...POND(PI * 0.8, PI * 2.75), [8, 5], [8, 7], [7, 7], [7, 9], [6, 9]];
const RIVER = [[6, 10], ...BANK(6, 11.4), [11, 9], [9, 9], [9, 8]];
const RIVER2 = [[5, 8], [5, 10], ...BANK(5, 1), [1, 9], [3, 9], [3, 8]];
const LONG = [[4, 8], [4, 10], ...BANK(4, 9), [9, 8], [9, 7], [12, 7], [12, 4], [11, 4], [11, 2], [7, 2], [7, 3], [6, 3]];
const SUNDAY = [[9, 8], ...AVE(9, 2), [2, 1], [5, 1], [5, 0], [8, 0], [8, 2], [7, 2], [7, 4], [5, 4], [5, 6], [6, 6]];
const BIG = [[4, 8], [4, 9], [1, 9], [1, 5], [2, 5], [2, 1], [5, 1], [5, 0], [9, 0], [9, 1], [13, 1], [13, 6], [12, 6], [12, 10], ...BANK(12, 7), [7, 9], [6, 9]];
const MARKET = [[6, 4], [5, 4], [5, 2], [7, 2], [7, 3], [6, 3], [6, 5]];
const EAST = [[10, 8], [10, 7], [13, 7], [13, 9], [11, 9], [11, 10], [8, 10], [8, 9], [6, 9]];

/** Metres along the corners, a place every 12 m or so, from the same door and back to it. */
export function streets(corners) {
  const all = [[6, 8], ...corners, [6, 8]];
  const spots = all.flatMap(([a, b], index) => {
    if (!index) return [P(a, b)];
    const [i, j] = all[index - 1];
    const parts = Math.max(1, Math.round(Math.max(Math.abs(a - i), Math.abs(b - j)) * 9));
    return Array.from({ length: parts }, (_, k) => P(i + ((a - i) * (k + 1)) / parts, j + ((b - j) * (k + 1)) / parts));
  });
  return spots;
}
const hill = ([x, y]) => 40 + 14 * Math.sin(x / 420 + 1) + 11 * Math.cos(y / 380) + 5 * Math.sin((x + y) / 210);

const uuid = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
/** One walk as the server keeps it. `pace` is in seconds a km; without `spots` it has no route. */
export function walk(number, title, ago, minutes, spots, pace, more = {}, place = PARK) {
  const dateKey = new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
  const startedAt = Date.parse(`${dateKey}T00:00:00Z`) + minutes * 60_000;
  let far = 0;
  let time = startedAt;
  const points = spots.map((spot, index) => {
    if (index) {
      const step = Math.hypot(spot[0] - spots[index - 1][0], spot[1] - spots[index - 1][1]);
      far += step;
      const grade = (hill(spot) - hill(spots[index - 1])) / (step || 1);
      time += step * pace * (1 + 0.05 * Math.sin(far / 260 + number) + Math.max(-0.05, Math.min(0.14, grade * 1.6)));
    }
    const [lat, lng] = at(spot, place);
    return { lat, lng, timeMs: Math.round(time), altitudeM: Math.round(hill(spot) * 10) / 10, segment: 0 };
  });
  const distanceM = more.distanceM ?? Math.round(far * 10) / 10;
  const movingMs = more.movingMs ?? time - startedAt;
  const elapsedMs = Math.round(movingMs * 1.035 + 70_000);
  return {
    version: 1, id: uuid(number), title, startedAt, endedAt: startedAt + elapsedMs, dateKey, distanceM, movingMs: Math.round(movingMs), elapsedMs,
    avgPaceSecPerKm: Math.round(movingMs / distanceM), elevationGainM: 22, elevationLossM: 22, steps: Math.round(distanceM / 0.752), stepsCounted: true,
    caloriesKcal: Math.round(distanceM * 0.036), weightKg: 72.5, route: points.length > 1 ? encodeRoute(points) : null, updatedAt: startedAt + elapsedMs, deletedAt: null, ...more,
  };
}

export const RIDE = 18;
/** The sixteen walks of the picture, a ride, and one without GPS. */
export const lived = () => [
  walk(1, 'Morning walk', 0, 2, streets(LAP), 712), walk(2, 'Park before dinner', 1, 1065, streets(LOOP), 721), walk(3, 'Morning walk', 2, 455, streets(CORNER), 704), walk(4, 'Long way round', 3, 1012, streets(LONG), 711),
  walk(5, 'By the river', 5, 640, streets(RIVER), 745), walk(6, 'Market and back', 6, 575, streets(MARKET), 738), walk(7, 'Park before dinner', 8, 1080, streets(LOOP), 716),
  walk(RIDE, 'Evening ride', 9, 1110, streets(BIG), 236, { steps: 412 }), walk(8, 'Morning walk', 10, 450, streets(CORNER), 715),
  walk(19, 'Lunch walk', 11, 745, [], 756, { distanceM: 1840, movingMs: 1_391_000, steps: 2447 }),
  walk(9, 'Long Sunday walk', 12, 605, streets(SUNDAY), 727), walk(10, 'Morning walk', 14, 458, streets(CORNER), 709), walk(11, 'Evening walk', 16, 1120, streets(LAP), 733), walk(12, 'Around the whole town', 19, 590, streets(BIG), 742),
  walk(13, 'By the river', 22, 1005, streets(RIVER2), 751), walk(14, 'Evening walk', 34, 1090, streets(EAST), 748), walk(15, 'Afternoon walk', 41, 880, streets(LAP), 757), walk(16, 'Morning walk', 47, 500, streets(MARKET), 762),
];
/** Steps of the picture's thirty days, the last one today. */
export const COUNTS = [6240, 7120, 9870, 5310, 5480, 7350, 8110, 9020, 6650, 10240, 14870, 5920, 7480, 8640, 6210, 8260, 9930, 12380, 7110, 8050, 8940, 7320, 5700, 10240, 6890, 6180, 10310, 8420, 9240, 5960];
export const dayAgo = (ago) => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
export const stepDays = (counts = COUNTS) => Object.fromEntries(counts.map((steps, index) => [dayAgo(counts.length - 1 - index), steps]));

// ---- The server ----

/** What the server has of walks. `sent` is every walk that arrived with its route, in order. */
export const kept = { walks: new Map(), deleted: [], sent: [], seq: 0 };
export function keep(walks) {
  for (const one of walks) kept.walks.set(one.id, { ...one, seq: ++kept.seq });
}
const person = (id, name) => ({ id, username: id, name, avatarUrl: null, bio: null, publicKey: null, keyVersion: 0 });
const ranked = (rows) => rows.map((row) => ({ ...row, rank: 1 + rows.filter(({ steps }) => steps > row.steps).length })).sort((a, b) => a.rank - b.rank);
/** Who takes part, and this person's own steps this week and last. */
export const board = { joined: true, shown: true, mine: [40_110, 37_120] };
const FRIENDS = { thisWeek: [['Mira', 46_380], ['Juno', 33_940], ['Pell', 21_450], ['Tomo', 12_080]], lastWeek: [['Mira', 51_900], ['Juno', 47_210], ['Tomo', 29_330], ['Pell', 24_800]] };
const STRANGERS = { thisWeek: [['Ilse V.', 71_240], ['Oskar D.', 63_910], ['Noor A.', 44_120], ['Bram H.', 30_270]], lastWeek: [['Ilse V.', 88_310], ['Noor A.', 69_450], ['Oskar D.', 61_730], ['Bram H.', 36_080]] };
const WEEKS = ['thisWeek', 'lastWeek'];
const friendsBoard = () => ({ joined: board.joined, ...Object.fromEntries(WEEKS.map((week, index) => [week, board.joined ? ranked([...FRIENDS[week].map(([name, steps]) => ({ person: person(name.toLowerCase(), name), steps })), { person: person(user.id, user.name), steps: board.mine[index] }]) : []])) });
const globalBoard = () => ({ isShown: board.joined && board.shown, ...Object.fromEntries(WEEKS.map((week, index) => [week, board.joined && board.shown ? ranked([
  ...STRANGERS[week].map(([name, steps]) => ({ name, person: null, isMe: false, steps })),
  ...FRIENDS[week].slice(0, 2).map(([name, steps]) => ({ name, person: person(name.toLowerCase(), name), isMe: false, steps })),
  { name: user.name, person: person(user.id, user.name), isMe: true, steps: board.mine[index] },
]) : []])) });

extra.answer = (method, path, query, input) => {
  if (path === '/walks' && method === 'GET') {
    const after = Number(query.after ?? 0);
    const fresh = [...kept.walks.values()].filter(({ seq }) => seq > after).sort((a, b) => a.seq - b.seq);
    const some = fresh.slice(0, 50);
    return { walks: some.map(({ seq: _, ...one }) => one), deleted: after ? kept.deleted.filter(({ seq }) => seq > after).map(({ id }) => id) : [], after: some.at(-1)?.seq ?? kept.seq, more: fresh.length > some.length };
  }
  const [, id] = path.match(/^\/walks\/([\w-]+)$/) ?? [];
  if (id && method === 'PUT') {
    kept.sent.push(input);
    keep([input]);
    return { ok: true };
  }
  if (id && method === 'DELETE') {
    kept.walks.delete(id);
    kept.deleted.push({ id, seq: ++kept.seq });
    return { ok: true };
  }
  if (path !== '/social/step-board') return null;
  if (method === 'GET') return query.scope === 'global' ? globalBoard() : friendsBoard();
  if (method === 'POST') Object.assign(board, { joined: true, shown: input.global ?? board.shown });
  if (method === 'DELETE') Object.assign(board, { joined: false, shown: false });
  return { joined: board.joined, isShown: board.shown };
};
/** Walks recorded on this phone, by id. */
export const arrived = () => new Set(kept.sent.map(({ id }) => id));

// ---- The phone ----

export const ALLOWED = ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACTIVITY_RECOGNITION'];
export const allow = async (names = ALLOWED) => { for (const name of names) await shell(`pm grant ${APP} android.permission.${name}`); };

/** What the phone's own step counter kept, as its file. The emulator has no counter. */
export async function countSteps(days) {
  await kill();
  const home = `/data/data/${APP}`;
  const file = `${home}/shared_prefs/walk_sensor_${user.id}.xml`;
  const rows = Object.entries(days).map(([dateKey, steps]) => `<int name="day_${dateKey}" value="${steps}" />`).join('');
  await shell(`mkdir -p ${home}/shared_prefs; echo ${phone.quoted(`<?xml version='1.0' encoding='utf-8' standalone='yes' ?><map>${rows}</map>`)} > ${file}; chown $(stat -c %u:%g ${home}) ${home}/shared_prefs ${file}; chmod 660 ${file}; restorecon -R ${home}/shared_prefs`);
}

/** The switch in Profile. With Nutrition off, Walk has its place in the bar. */
export async function switchOn() {
  await page('profile', 'Sign in on a computer');
  const toggle = (node) => node.desc === 'Walk Tracker' && node.type.endsWith('Switch');
  await reveal(toggle, { top: 90, bottom: view.height - 40 });
  const node = await phone.settled(toggle);
  if (!node.checked) {
    await tap(toggle);
    await until('Walk Tracker on', async () => (await find(toggle)).checked);
  }
  await phone.back();
  await sleep(800);
}
export async function walkTab() {
  await tap(isTab('Walk'));
  await find(/^(Start walk|Walk anyway|Walking now|Paused|Paused by itself|Your walk was kept|Count your steps)$/, { timeout: 30_000 });
  await sleep(900);
}
/** No way to anybody: neither the made-up server nor the map's. */
export async function online(on) {
  if (on) await connect();
  else await disconnect();
  await shell(`svc wifi ${on ? 'enable' : 'disable'}; svc data ${on ? 'enable' : 'disable'}`);
  await sleep(on ? 6000 : 2000);
}
export async function back(text = /^(Start walk|Walk anyway)$/) {
  await phone.back();
  await find(text);
  await sleep(600);
}

/** Somebody with the phone in their hand, on a way given in metres. */
export function walker(way, place = PARK) {
  const far = [0];
  way.forEach((spot, index) => { if (index) far.push(far[index - 1] + Math.hypot(spot[0] - way[index - 1][0], spot[1] - way[index - 1][1])); });
  const me = {
    metres: 0,
    spot() {
      const index = Math.max(1, far.findIndex((value) => value >= me.metres));
      const [a, b] = [way[index - 1], way[index]];
      const share = (me.metres - far[index - 1]) / (far[index] - far[index - 1] || 1);
      return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    },
    async here(speed = 0) {
      const [lat, lng] = at(me.spot(), place);
      await adb('emu', 'geo', 'fix', lng.toFixed(6), lat.toFixed(6), hill(me.spot()).toFixed(1), '12', String(speed * 1.944));
    },
    /** Goes on for so long, one fix a second. */
    async go(seconds, speed = 3.5) {
      const [from, start] = [Date.now(), me.metres];
      for (let past = 0; past < seconds; ) {
        past = (Date.now() - from) / 1000;
        me.metres = Math.min(far.at(-1), start + past * speed);
        await me.here(speed);
        await sleep(Math.max(0, 1000 - ((Date.now() - from) % 1000)));
      }
    },
    async stand(seconds) {
      for (let past = 0; past < seconds; past += 3) {
        await me.here();
        await sleep(3000);
      }
    },
  };
  return me;
}

/** From the Walk page to a walk that is being recorded. */
export async function startWalk(me) {
  await tap(/^(Start walk|Walk anyway)$/);
  for (let look = 0; look < 30 && !(await has(/^Ready$/, 1000)); look++) await me.stand(3);
  await tap(/^Start$/);
  await find(HOLD, { timeout: 20_000 });
}
export const HOLD = 'Hold to finish walk';
export const recorded = async () => Number(/[\d.]+/.exec((await find(/^Distance: [\d.]+ km/)).desc)[0]) * 1000;
export const clockNow = async () => (await find(/^Time: [\d:]+$/)).desc.slice(6).split(':').reduce((total, part) => total * 60 + Number(part), 0);
export const nearly = (actual, wanted, share, what) => check(Math.abs(actual - wanted) <= wanted * share, `${what}: ${Math.round(actual)} of ${Math.round(wanted)} m`);
/** Holds the button until the walk is saved, and waits for its page. */
export async function finish() {
  const button = await find(HOLD);
  await phone.swipe(Math.round(button.x), Math.round(button.y), Math.round(button.x), Math.round(button.y), 1900);
  await find(/^Moving time: /, { timeout: 40_000 });
  await sleep(1200);
}
export { restart, today };
