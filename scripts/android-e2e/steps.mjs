// Steps among friends, a ride, and the Walk page's map line on the emulator, against a made-up local
// server (PART=friends), a recorded ride (PART=ride), and in offline mode with the internet cut (PART=map). The emulator has no
// step counter: the totals on screen are the server's own, and none are sent.
// Each part has its own emulator. Pictures land in $OUT.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import * as phone from './phone.mjs';

const { APP, adb, find, gone, has, launch, kill, openLink, shell, shot, sleep, swipe, tap } = phone;
const { decodeRoute, encodeRoute } = await import(`${process.env.GITHUB_WORKSPACE}/apps/mobile/src/lib/walk/codec.ts`);

// ---- A server with invented people ----

const user = { id: 'river', name: 'River', email: 'river@example.invalid', createdAt: new Date().toISOString() };
const token = randomBytes(32).toString('hex');
const person = (id, name) => ({ id, username: id, name, avatarUrl: null, bio: null, publicKey: null, keyVersion: 0 });
const [mira, tomas, ada, jon] = [person('mira', 'Mira Sen'), person('tomas', 'Tomas Lind'), person('ada', 'Ada Cole'), person('jon', 'Jonathan Alexander Parkinson')];

let hasBoard = false;
let joined = false;
let shown = false;
let friends = [];
let profile = null;
let recovery = null;
let walks = [];
const calls = [];

const ranked = (rows) => rows.map(([who, steps]) => ({ person: who, steps, rank: 1 + rows.filter(([, more]) => more > steps).length }))
  .sort((a, b) => a.rank - b.rank);
function board() {
  if (!joined) return { joined, thisWeek: [], lastWeek: [] };
  const mine = (steps) => [[profile, steps]];
  const theirs = (...steps) => friends.map((friend, index) => [friend, steps[index]]);
  return { joined, thisWeek: ranked([...theirs(52_310, 48_204, 48_204, 12_045), ...mine(31_906)]), lastWeek: ranked([...theirs(60_112, 71_480, 39_006, 0), ...mine(74_950)]) };
}

/** Everyone: friends with their faces, strangers as a short name. The reader is far down. */
function everyone() {
  if (!joined || !shown) return { isShown: false, thisWeek: [], lastWeek: [] };
  const known = (who, name = who.name) => ({ name, person: who, isMe: who === profile });
  const stranger = (name) => ({ name, person: null, isMe: false });
  const rows = [[stranger('Noor A.'), 88_120], [stranger('Li'), 71_004], [known(mira), 52_310], [stranger('Oskar V.'), 50_900], [known(tomas), 48_204], [known(ada), 48_204]]
    .map(([who, steps], index, all) => ({ ...who, steps, rank: 1 + all.filter(([, more]) => more > steps).length }));
  return { isShown: true, thisWeek: [...rows, { ...known(profile), steps: 31_906, rank: 124 }], lastWeek: rows.slice(0, 3) };
}

const server = createServer({ key: readFileSync('local.key'), cert: readFileSync('local.crt') }, async (req, res) => {
  const [address, query = ''] = req.url.split('?');
  const path = address.slice(4);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const reply = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (req.method !== 'GET') calls.push([req.method, path, input]);
  if (path === '/auth/login') return reply({ token, user });
  if (path === '/auth/me') return reply({ user });
  if (path === '/auth/providers') return reply({ googleEnabled: false });
  if (path === '/goals') return reply({ goals: [], checkIns: [] });
  if (path === '/reminders') return reply({ reminders: [] });
  if (path === '/collections') return reply({ collections: [] });

  if (path === '/walks') return reply({ walks: query.includes('after=0') ? walks : [], deleted: [], after: walks.length, more: false });
  if (path.startsWith('/walks/')) return reply({ ok: true });

  if (path === '/social/me') {
    if (req.method === 'PUT') profile = { ...person(user.id, user.name), readReceipts: true, showOnline: true, ...profile, ...input };
    return reply({ profile, suggested: { name: user.name, avatarUrl: null, username: user.id }, hasRecovery: recovery !== null, badge: 0 });
  }
  if (path === '/social/keys') {
    recovery = input.recovery;
    profile = { ...profile, publicKey: input.publicKey, keyVersion: profile.keyVersion + 1 };
    return reply({ ok: true });
  }
  if (path === '/social/keys/recovery') return reply({ recovery, publicKey: profile?.publicKey, version: profile?.keyVersion });
  if (path === '/social/friends') return reply({ friends, incoming: [], outgoing: [] });
  if (path === '/social/links') return reply({ links: [] });
  if (path === '/social/conversations') return reply({ conversations: [], hasMore: false, next: null });
  if (path === '/social/compare') return reply({ range: 'week', startDateKey: await today(), endDateKey: await today(), players: [], record: null });
  if (path === '/social/step-board' && hasBoard) {
    if (req.method === 'POST') {
      joined = true;
      shown = input.global ?? shown;
    }
    if (req.method === 'DELETE') joined = shown = false;
    if (req.method === 'GET') return reply(query.includes('scope=global') ? everyone() : board());
    return reply({ joined, isShown: shown });
  }
  return reply({ error: 'Unavailable' }, 404);
});
const boardCalls = (method) => calls.filter(([verb, path]) => verb === method && path === '/social/step-board').length;

// ---- The phone ----

function check(ok, what) {
  if (!ok) throw new Error(what);
  console.log('ok', what);
}
const connect = () => adb('reverse', 'tcp:9443', 'tcp:9443');
async function disconnect() {
  await adb('reverse', '--remove', 'tcp:9443');
  // The tunnel keeps the connections it already has.
  server.closeAllConnections();
}
const today = async () => (await shell('date +%F')).trim();
const go = (path) => openLink(`progressgraph-staging:///${path}`);
const field = (index) => phone.focus(async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'))[index]);
const toggle = (name) => (node) => node.desc === name && node.type.endsWith('Switch');
/** Scrolls until it is clear of the header and the tab bar: down to the end, then back up. */
async function reveal(query) {
  for (let look = 0; look < 24; look++) {
    const node = await has(query, look ? 0 : 3000);
    if (node && node.y > 200 && node.y < 1350) return node;
    const up = look > 7;
    await swipe(360, up ? 600 : 1150, 360, up ? 1150 : 600, 800);
    await sleep(700);
  }
  throw new Error(`Not on this page: ${query}`);
}
async function walkPage() {
  // From Today, so the page starts at its top and reads the list again.
  await go('');
  await find('Overview', { timeout: 30_000 });
  await go('walk');
  // The tab keeps its place.
  for (let look = 0; look < 20 && !(await has('Start walk', 700)); look++) await swipe(360, 500, 360, 1300, 250);
  await find('Start walk');
  await sleep(1500);
}
async function setDark(on) {
  await go('profile');
  const dark = toggle('Dark mode');
  await reveal(dark);
  if ((await find(dark)).checked !== on) await tap(dark);
  await sleep(1200);
}
async function setText(scale) {
  await shell(`settings put system font_scale ${scale}`);
  await sleep(3000);
}

try {
  server.listen(9443, '127.0.0.1');
  await shell('wm size 720x1600; wm density 280; settings put secure autofill_service null; cmd uimode night no');
  await phone.startDriver();
  phone.installApp(process.env.APK);
  for (const name of ['POST_NOTIFICATIONS', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACTIVITY_RECOGNITION']) await shell(`pm grant ${APP} android.permission.${name}`);

  await { friends: withFriends, ride, map }[process.env.PART]();
} catch (error) {
  await shot('failure').catch(() => {});
  console.log(await phone.outline().catch(() => ''));
  console.log(calls.map(([method, path]) => `${method} ${path}`).join('\n'));
  throw error;
} finally {
  server.close();
  server.closeAllConnections();
}

async function signIn() {
  await launch();
  await find('Continue offline', { timeout: 60_000 });
  await field(0);
  await phone.type(user.email);
  await field(1);
  await phone.type(randomBytes(12).toString('hex')).catch(() => { throw new Error('Could not fill password'); });
  await phone.key('KEYCODE_ENTER');
  await find('Overview', { timeout: 45_000 });
}

/** A recorder on a real road: fast, a red light, the screen off, and a phone that closes the app on the way. */
async function ride() {
  const LNG = -73.9665; // Central Park, a public place.
  const MPS = 15;
  let north = 0;
  let paused = 0;
  /** Drives on for `seconds` at 54 km/h, one fix a second, and counts the looks at which it was paused. */
  const drive = async (seconds, { look = true } = {}) => {
    const from = Date.now();
    const start = north;
    for (let at = 0; at < seconds; ) {
      at = (Date.now() - from) / 1000;
      north = start + at * MPS;
      await adb('emu', 'geo', 'fix', LNG.toFixed(6), (40.7712 + north / 111_195).toFixed(6), '25', '12', String(MPS * 1.944));
      // It starts from a light, so the first seconds may still say so.
      if (look && at > 12 && at % 6 < 1.5 && (await has(/Auto-paused/))) paused++;
      await sleep(Math.max(0, 1000 - ((Date.now() - from) % 1000)));
    }
  };
  const stand = async (seconds) => {
    for (let sec = 0; sec < seconds; sec += 3) {
      await adb('emu', 'geo', 'fix', LNG.toFixed(6), (40.7712 + north / 111_195).toFixed(6), '25', '12', '0');
      await sleep(3000);
    }
  };
  const recorded = async () => Number(/[\d.]+/.exec((await find(/^Distance: [\d.]+ km/)).desc)[0]) * 1000;

  await signIn();
  await walkPage();
  await tap('Start walk');
  for (let look = 0; look < 30 && !(await has('GPS ready', 1000)); look++) await stand(3);
  await tap(/^Start$/);
  await find(/Hold to finish/, { timeout: 20_000 });

  await drive(60);
  await shot('ride-fast');
  check(paused === 0, 'a minute at 54 km/h never pauses it');
  let metres = await recorded();
  check(Math.abs(metres - north) < north * 0.12, `it counts ${metres} of ${Math.round(north)} m`);

  await stand(36);
  await find(/Auto-paused/, { timeout: 20_000 });
  check(true, 'a red light pauses the clock');
  await shot('ride-light');
  await drive(30);
  check(paused === 0, 'and it goes on by itself');

  await phone.key('KEYCODE_SLEEP');
  await drive(45, { look: false });
  await phone.key('KEYCODE_WAKEUP');
  await shell('wm dismiss-keyguard');
  await find(/Hold to finish/, { timeout: 30_000 });
  await drive(4, { look: false });
  metres = await recorded();
  check(Math.abs(metres - north) < north * 0.12, `with the screen off it counts ${metres} of ${Math.round(north)} m`);

  // Closed for over two minutes while the ride goes on.
  await kill();
  const closedAt = Date.now();
  while (Date.now() - closedAt < 130_000) await sleep(1000);
  north += 1_500;
  await stand(3);
  await launch();
  await find('Overview', { timeout: 45_000 });
  await go('walk');
  await reveal('Unfinished walk recovered');
  await tap('Resume');
  await find(/Hold to finish/, { timeout: 30_000 });
  await drive(30, { look: false });
  metres = await recorded();
  check(Math.abs(metres - north) < north * 0.12, `closed on the way it counts ${metres} of ${Math.round(north)} m`);
  await shot('ride-whole');

  const button = await find(/Hold to finish/);
  await swipe(button.x, button.y, button.x, button.y, 1800);
  await find('Moving time', { timeout: 30_000 });
  await sleep(4000);
  await shot('ride-saved');
  const saved = () => calls.find(([method, path, walk]) => method === 'PUT' && path.startsWith('/walks/') && walk.route)?.[2];
  for (let look = 0; look < 60 && !saved(); look++) await sleep(1000);
  const route = decodeRoute(saved().route);
  check(route.at(-1).segment === 0, `the saved route is one line of ${route.length} points`);
  check(Math.abs(saved().distanceM - north) < north * 0.1, `${Math.round(saved().distanceM)} of ${Math.round(north)} m saved, ${Math.round(saved().movingMs / 1000)} s moving`);
}

async function withFriends() {
  const GROUP = 'Leaderboard';
  const JOIN = 'Everyone sees your first name, last initial and weekly steps.';
  const place = (rank, name, steps) => `${rank}, ${name}, ${steps} steps`;
  /** One of the two dropdowns, from what it says to something else. */
  const choose = async (menu, from, to) => {
    await tap(`${menu}, ${from}`);
    await tap(to);
    await find(`${menu}, ${to}`);
  };

  // ---- A server from before the list ----
  await signIn();
  await walkPage();
  check(!(await has(GROUP, 4000)), 'no group without the route');
  await shot('walk-old-server');

  // ---- The map button ----
  await tap('Offline maps');
  await find('Download', { timeout: 20_000 });
  check(true, 'the map button opens Offline maps');
  await phone.back();
  await find('Start walk');
  for (let look = 0; look < 6; look++) await swipe(360, 1250, 360, 450, 300);
  await sleep(800);
  await find('Walks stay private to your account.');
  check(!(await has('Offline maps')), 'no Offline maps row at the bottom any more');

  // ---- Nobody to compare with yet ----
  hasBoard = true;
  await walkPage();
  await shot('walk-with-button');
  await tap(GROUP);
  await find('Choose your name first');
  await shot('board-no-profile');
  await tap('Set up profile');
  await find('Available', { timeout: 30_000 });
  if (!(await has('Continue'))) await phone.back();
  await tap('Continue');
  await find(/^Recovery code, /, { timeout: 60_000 });
  await tap('I saved it');
  await gone('I saved it');
  friends = [mira, tomas, ada, jon];
  await kill();
  await launch();
  await find('Overview', { timeout: 45_000 });

  // ---- Join ----
  await walkPage();
  check(!(await has(JOIN)) && !(await has(/Mira/)), 'the page itself shows no list');
  await tap(GROUP);
  await find(JOIN);
  check(!(await has(/Mira/)), 'nobody is shown before joining');
  await shot('board-join');
  await tap('Join');
  await find(place('1st', 'Noor A.', '88,120'), { timeout: 30_000 });
  check(boardCalls('POST') === 1, 'joined with one tap');
  await find(place('124th', 'You', '31,906'));
  check(await has(place('3rd', 'Mira Sen', '52,310')), 'everyone, with the reader’s own place');
  await shot('global-this-week');
  await tap('Who, Global');
  await find('Friends');
  await shot('dropdown');
  await phone.back();
  await gone('Friends');
  check(await has('Who, Global'), 'back closes the menu and changes nothing');
  await choose('Who', 'Global', 'Friends');
  await find(place('1st', 'Mira Sen', '52,310'));
  for (const row of [place('2nd', 'Tomas Lind', '48,204'), place('2nd', 'Ada Cole', '48,204'), place('4th', 'You', '31,906')]) await find(row);
  check(true, 'a tie shares its place, and the reader has their own');

  // ---- Everyone ----
  await find(place('5th', jon.name, '12,045'));
  await shot('list-this-week');
  await choose('When', 'This week', 'Last week');
  await find(place('1st', 'You', '74,950'));
  await shot('list-last-week');
  await phone.back();
  await gone('When, Last week');
  await find('Start walk');
  check(true, 'closing it leaves the Walk page as it was');
  await go('compare?view=steps');
  await tap('Progress');
  await find(/^Compare with Mira Sen/);
  await shot('compare-progress');
  await tap('Steps');
  await find(place('1st', 'Mira Sen', '52,310'));

  // ---- Without a connection ----
  await disconnect();
  await reveal(toggle('Share my steps'));
  await tap(toggle('Share my steps'));
  await sleep(2500);
  check((await find(toggle('Share my steps'), { timeout: 30_000 })).checked && joined, 'leaving needs a connection, and the switch says so');
  await kill();
  await launch();
  await find('Overview', { timeout: 45_000 });
  await walkPage();
  check(!(await has(GROUP, 5000)), 'opened without a connection, there is no group');
  await shot('walk-no-connection');
  await connect();
  await shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  await launch();
  await find(GROUP, { timeout: 60_000 });
  check(true, 'it comes back with the connection');

  // ---- A ride ----
  // Central Park, a public place. One slow walk, and one route no legs cover in 140 steps.
  const now = Number((await shell('date +%s')).trim()) * 1000;
  const recorded = (id, title, minutes, meters, steps) => {
    const startedAt = now - 60 * 60_000;
    const movingMs = minutes * 60_000;
    const points = Array.from({ length: 60 }, (_, index) => ({ lat: 40.7712 + (index * meters) / 60 / 111_320, lng: -73.9742 + Math.sin(index / 9) * 0.0006, timeMs: startedAt + (index * movingMs) / 60, altitudeM: 25, segment: 0 }));
    return {
      version: 1, id, title, startedAt, endedAt: startedAt + movingMs, dateKey: '', distanceM: meters, movingMs, elapsedMs: movingMs,
      avgPaceSecPerKm: Math.round((minutes * 60_000) / meters), elevationGainM: 0, elevationLossM: 0, steps, stepsCounted: true,
      caloriesKcal: 100, weightKg: 70, route: encodeRoute(points), updatedAt: now, deletedAt: null,
    };
  };
  const dateKey = await today();
  walks = [
    { ...recorded('11111111-1111-4111-8111-111111111111', 'Park walk', 26, 2_100, 2_900), dateKey },
    { ...recorded('22222222-2222-4222-8222-222222222222', 'Across town', 22, 8_400, 140), dateKey },
  ];
  await kill();
  await launch();
  await find('Overview', { timeout: 45_000 });
  await walkPage();
  await find('2,900', { timeout: 60_000 });
  check(await has('2.10 km') && !(await has('10.50 km')), 'a ride adds no steps and no distance to today');
  await shot('walk-with-ride');
  const card = /^Across town, .*Looks like a ride$/;
  await reveal(card);
  await shot('ride-card');
  await tap(card);
  await find('It was a walk');
  await shot('ride-page');
  await tap('It was a walk');
  await gone('It was a walk');
  check(!(await has('Looks like a ride')), 'one tap clears it');
  await walkPage();
  await find('3,040');
  check(await has('10.50 km'), 'then it counts');
  const sent = () => calls.some(([method, path, walk]) => method === 'PUT' && path.startsWith('/walks/2222') && walk.confirmedWalk === true);
  for (let look = 0; look < 60 && !sent(); look++) await sleep(1000);
  check(sent(), 'the account keeps the answer');

  // ---- Off the list of everyone, and back ----
  await walkPage();
  await tap(GROUP);
  await tap(toggle('Show me in Global'));
  await find('Show me');
  check(joined && !shown && !(await has(/Noor/)), 'the switch hides the reader and the list, and keeps friends');
  await shot('global-off');
  await tap('Show me');
  await find(place('1st', 'Noor A.', '88,120'));

  // ---- Leave, then dark and large text ----
  await choose('Who', 'Global', 'Friends');
  await tap(toggle('Share my steps'));
  await find(JOIN);
  check(boardCalls('DELETE') === 1 && !(await has(/Mira/)), 'the switch leaves at once and hides everyone');
  await shot('list-left');
  await phone.back();
  await gone(JOIN);

  for (const [name, scale, dark] of [['dark', 1, true], ['large', 1.45, false], ['large-dark', 1.45, true]]) {
    await setText(1);
    await setDark(dark);
    await setText(scale);
    await walkPage();
    await shot(`walk-with-button-${name}`);
    await tap(GROUP);
    await find(JOIN);
    await shot(`board-join-${name}`);
    await tap('Join');
    await find(place('1st', 'Noor A.', '88,120'), { timeout: 30_000 });
    await shot(`global-${name}`);
    await tap('When, This week');
    await find('Last week');
    await shot(`dropdown-${name}`);
    await phone.back();
    await gone('Last week');
    await choose('Who', 'Global', 'Friends');
    await find(place('1st', 'Mira Sen', '52,310'));
    await shot(`list-${name}`);
    for (let look = 0; look < 4 && !(await has(toggle('Share my steps'), 500)); look++) await swipe(360, 1200, 360, 800, 400);
    await tap(toggle('Share my steps'));
    await find(JOIN);
    await phone.back();
    await gone(JOIN);
  }
  console.log(`steps sent: ${boardCalls('PUT')} (this phone counts none)`);
}

/** The Walk page in offline mode, and the line for a map without its tiles. */
async function map() {
  const LINE = /^Map (offline|unavailable)/;
  // Two public parks an ocean apart, so nothing kept for one can draw the other.
  const NEAR = [-73.9665, 40.7812];
  const FAR = [-0.1657, 51.5073];
  const online = async (on) => {
    await shell(`svc wifi ${on ? 'enable' : 'disable'}; svc data ${on ? 'enable' : 'disable'}`);
    await sleep(on ? 8000 : 2000);
  };
  async function ready([lng, lat]) {
    await walkPage();
    await tap('Start walk');
    for (let look = 0; look < 30; look++) {
      await adb('emu', 'geo', 'fix', String(lng + look * 0.00001), String(lat), '25');
      if (look > 3 && (await has('GPS ready', 1000))) return;
      await sleep(500);
    }
    throw new Error('No GPS');
  }
  /** Keeps the place fresh, and says whether the line came up within `seconds`. */
  async function line([lng, lat], seconds) {
    for (let look = 0; look < seconds; look++) {
      if (look % 3 === 0) await adb('emu', 'geo', 'fix', String(lng + look * 0.00001), String(lat), '25');
      if (await has(LINE)) return true;
      await sleep(700);
    }
    return false;
  }

  await disconnect();
  await launch();
  await tap('Continue offline', { timeout: 60_000 });
  await find('Use offline');
  await tap('Continue offline', { last: true });
  await find('Collections', { timeout: 45_000 });
  await walkPage();
  check(!(await has('Leaderboard', 4000)), 'offline mode has no group');
  await shot('walk-offline-mode');

  // Both styles land on the phone, with the tiles of one park.
  for (const dark of [true, false]) {
    await setDark(dark);
    await ready(NEAR);
    // A style that did not arrive in time is asked for again when the app comes back to the front.
    for (let look = 0; look < 6 && (await line(NEAR, 25)); look++) {
      console.log('no map yet');
      await phone.key('KEYCODE_HOME');
      await sleep(3000);
      await launch();
    }
    check(!(await line(NEAR, 25)), `no line while the map shows (${dark ? 'dark' : 'light'})`);
    await shot(`map-online-${dark ? 'dark' : 'light'}`);
  }

  await online(false);
  await kill();
  await launch();
  await find('Collections', { timeout: 45_000 });
  await ready(NEAR);
  check(!(await line(NEAR, 25)), 'no line without internet where the tiles are on the phone');
  await shot('map-offline-with-tiles');

  await ready(FAR);
  check(await line(FAR, 40), 'the line comes up where the tiles are not');
  await shot('map-offline-line');
  await tap(/^Start$/);
  await find(/Hold to finish/, { timeout: 20_000 });
  check(await line(FAR, 40), 'also while recording');
  await shot('map-offline-line-recording');
  await tap(LINE);
  await find('Download', { timeout: 20_000 });
  check(true, 'it opens Offline maps');
  await phone.back();
  await find(/Hold to finish/);

  await online(true);
  await gone(LINE, 90_000);
  check(true, 'it goes away once the tiles arrive');
  await sleep(3000);
  await shot('map-back-online');
  await tap('Discard walk');
  await find('Discard this walk?');
  await tap(/^discard$/i, { last: true });
  await find('Start walk');

  await online(false);
  for (const [name, scale, dark] of [['dark', 1, true], ['large', 1.45, false]]) {
    await setText(1);
    await setDark(dark);
    await setText(scale);
    await walkPage();
    await shot(`walk-top-${name}`);
    // A third park: the second one's tiles are on the phone by now.
    const other = [2.2474, 48.8624];
    await ready(other);
    check(await line(other, 40), `the line comes up (${name})`);
    await shot(`map-offline-line-${name}`);
  }
}
