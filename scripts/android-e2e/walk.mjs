// Walk on the emulator, one part per emulator, against the made-up server and made-up GPS in Central
// Park: `record` walks a whole walk, `offline` the same without internet and with the app killed on the
// way, `page` presses through the Walk page, the leaderboard and offline maps, `first` is somebody new who
// refuses at first, `many` has 300 walks and two far apart places. `you`, `plain`, `sizes` and `text`
// take the pictures. The emulator has no step counter; what one kept before is put on it as a file.
import { localRequest } from './backend.mjs';
import { check, editBar, equal, inDp, isTab, isTile, note, open, openAll, openTile, restart, run, setLook, setScreen, signIn, step as part, until, view } from './driver.mjs';
import * as phone from './phone.mjs';
import * as life from './stroll.mjs';

const { APP, find, gone, has, launch, kill, shell, shot, sleep, tap } = phone;
const { HOLD, arrived, back, clockNow, finish, kept, nearly, online, recorded, startWalk, walkTab, walker } = life;

// ---- Moving around ----

/** A step that starts on the Walk page, whatever the one before left behind. */
const step = (name, task) => part(name, async () => {
  if (await has(isTab('Today'))) {
    await tap(isTab('Walk'));
    await sleep(900);
  }
  await task();
});

const pull = async (by) => {
  const from = by < 0 ? view.height * 0.72 : view.height * 0.3;
  // At the very edge, where no graph or map takes the finger.
  await phone.swipe(Math.round((view.width - 5) * view.scale), Math.round(from * view.scale), Math.round((view.width - 5) * view.scale), Math.round((from + by) * view.scale), 350);
  await sleep(550);
};
/** Scrolls until it stands between `top` and what covers the bottom. */
async function reveal(query, { top = 70, room = 104 } = {}) {
  const floor = view.height - room;
  let way = -1;
  let last = '';
  for (let look = 0; look < 60; look++) {
    const node = await has(query, look ? 0 : 1500);
    const at = node && inDp(node);
    if (at && at.top > top && at.bottom < floor) return phone.settled(query);
    // Taller than the room there is: its top is enough.
    if (at && at.bottom - at.top > floor - top && at.top > top - 20 && at.top < top + 60) return phone.settled(query);
    if (at) await pull(at.top <= top ? Math.max(50, Math.min(260, top - at.top + 30)) : -Math.max(50, Math.min(260, at.bottom - floor + 30)));
    else {
      await pull(way * 250);
      const now = (await phone.nodes()).map((one) => one.box.join()).join(' ');
      if (now === last) way = -way;
      last = now;
    }
  }
  throw new Error(`Not on this page: ${query}`);
}
const press = async (query, options) => { await reveal(query, options); return tap(query); };
const TITLE = (node) => node.text === 'Walk' && node.y < view.height * view.scale * 0.5;
async function toTop() {
  for (let look = 0; look < 30; look++) {
    const title = await has(TITLE);
    if (title && inDp(title).top > 20) return sleep(300);
    await pull(title ? 90 : 300);
  }
  throw new Error('The top of the page does not come');
}
const tab = (name) => (node) => node.desc === name && node.clickable && !isTab(name)(node);

/** The app with Walk in its bar. */
async function begin({ walks = [], counts, allowed = life.ALLOWED, world = 'full' } = {}) {
  await signIn();
  await open(world);
  await localRequest({ method: 'PUT', path: '/api/preferences', query: {}, body: { nutritionEnabled: false } });
  await life.allow(allowed);
  life.keep(walks);
  if (counts) await life.countSteps(counts);
  await restart();
  await life.switchOn();
  await restart();
  await walkTab();
  if (walks.length) await until('the walks from the account', async () => { await toTop(); await reveal('Walks'); return has(/, \d+\.\d\d km, /); }, 90_000);
  await toTop();
}
const closeNotices = async () => { for (let look = 0; look < 4; look++) { const close = await has(/^Close, /); if (!close) return; await tap(/^Close, /); await sleep(500); } };
const STREETS = life.streets([[8, 8], [8, 5], [10, 5], [10, 9], [6, 9]]);

// ---- A whole walk ----

async function record() {
  await setScreen(780, 1688, 320);
  await begin();
  const me = walker(STREETS);
  let name = '';

  await step('no GPS at first: Start waits, and a walk without a route is offered', async () => {
    // The virtual phone always knows a place, so its location is off at first.
    await shell('settings put secure location_mode 0');
    await tap('Start walk');
    await find('Looking for GPS');
    await find('Location is off. A walk needs it for its route.');
    await tap(/^Start$/);
    await sleep(800);
    check(!(await has(HOLD)), 'and starts nothing');
    await find('Start without GPS, no route', { timeout: 30_000 });
    await shot('looking');
    await shell('settings put secure location_mode 3');
    await gone(/^Location is off/, 30_000);
    await me.stand(6);
    for (let look = 0; look < 10 && !(await has(/^Ready$/, 1000)); look++) await me.stand(3);
    await find(/^Ready$/);
    check(!(await has('Start without GPS, no route')), 'with GPS that offer is gone');
    await shot('ready');
  });

  await step('it counts while walking', async () => {
    if (await has('Start walk', 1000)) await startWalk(me);
    else { await tap(/^Start$/); await find(HOLD, { timeout: 20_000 }); }
    check(await has('Discard walk', 3000), 'a start by mistake can be thrown away');
    await closeNotices();
    await me.go(50);
    await find(/Walk status: Walking$/);
    nearly(await recorded(), me.metres, 0.15, 'after 50 s');
    check(!(await has('Discard walk')), 'a real walk cannot');
    await shot('recording');
  });

  await step('standing still pauses it by itself, and walking goes on', async () => {
    await me.stand(42);
    await find(/Walk status: Paused by itself$/, { timeout: 30_000 });
    await shot('paused-itself');
    const [time, metres] = [await clockNow(), await recorded()];
    await me.stand(9);
    equal(await clockNow(), time, 'seconds on the clock');
    equal(await recorded(), metres, 'metres');
    await me.go(20);
    await find(/Walk status: Walking$/, { timeout: 15_000 });
    check((await clockNow()) > time && (await recorded()) > metres, 'both go on');
  });

  await step('the page can be left, and the walk goes on', async () => {
    await tap('Back to Walk');
    const card = await find(/^Walking now, /);
    await shot('walk-while-recording');
    await me.go(12);
    await until('more on the card', async () => (await find(/^Walking now, /)).desc !== card.desc);
    await tap(/^Walking now, /);
    await find(HOLD);
  });

  await step('Pause by hand, and Resume', async () => {
    await tap('Pause');
    await find(/Walk status: Paused$/);
    const time = await clockNow();
    await me.stand(6);
    equal(await clockNow(), time, 'seconds on the clock');
    await shot('paused');
    await tap('Resume');
    await find(/Walk status: Walking$/, { timeout: 15_000 });
    await me.go(8);
  });

  await step('with the screen off it counts on', async () => {
    const before = [await recorded(), me.metres];
    await phone.key('KEYCODE_SLEEP');
    await me.go(50);
    await phone.key('KEYCODE_WAKEUP');
    await shell('wm dismiss-keyguard');
    await find(HOLD, { timeout: 30_000 });
    await me.go(4);
    nearly((await recorded()) - before[0], me.metres - before[1], 0.2, 'with the screen off');
  });

  await step('without the map the figures take its place', async () => {
    await tap('Hide map');
    await sleep(800);
    await shot('no-map');
    await tap('Show map');
    await sleep(2500);
  });

  await step('held long enough it is saved, exactly once', async () => {
    while (me.metres < 1_150) await me.go(20);
    const button = await find(HOLD);
    await phone.swipe(button.x, button.y, button.x, button.y, 400);
    await sleep(900);
    check(await has(HOLD), 'a short press does nothing');
    const metres = await recorded();
    await finish();
    await find('Saved');
    await shot('saved');
    nearly(Number(/[\d.]+/.exec((await find(/^Distance: /)).desc)[0]) * 1000, metres, 0.06, 'saved');
    // At once closed for good: what was saved must not come back as a walk the phone cut off.
    await kill();
    await launch();
    await find(isTab('Today'), { timeout: 60_000 });
    await walkTab();
    check(!(await has('Your walk was kept', 3000)), 'nothing is left of the recording');
    await reveal('Walks');
    await until('the walk on the server', () => kept.sent.length > 0, 90_000);
    await sleep(3000);
    equal(arrived().size, 1, 'walks on the server');
    equal(kept.sent.length, 1, 'times it was sent');
    check(kept.sent[0].route.length > 200, 'with its route');
    name = kept.sent[0].title;
    await reveal(new RegExp(`^${name}, `));
    equal((await phone.nodes()).filter(({ desc }) => desc.startsWith(`${name}, `)).length, 1, 'rows in the list');
    check(!(await has(/Your walk was kept|Walking now/)), 'and nothing is left of the recording');
    await shot('in-the-list');
  });

  await step('pace, height and every kilometre along it', async () => {
    await press(new RegExp(`^${name}, `));
    await find(/^Moving time: /);
    await reveal(tab('Pace'), { room: 30 });
    const graph = (word) => (node) => node.desc.startsWith(`${word} along the walk. `);
    await find(graph('Pace'));
    await tap(tab('Height'));
    const box = inDp(await reveal(graph('Height'), { room: 20 }));
    const y = (box.top + box.bottom) / 2;
    const line = (action, part) => shell(`input motionevent ${action} ${Math.round((box.left + 14 + (box.right - box.left - 68) * part) * view.scale)} ${Math.round(y * view.scale)}`);
    await line('DOWN', 0.7);
    for (const part of [0.66, 0.6, 0.5, 0.4]) { await line('MOVE', part); await sleep(250); }
    await find(/^m high, 0\.\d\d km in$/);
    await find(/ on the way$/);
    await shot('along', 0);
    await line('UP', 0.4);
    await find('m climbed');
    await press(tab('Every km'), { room: 30 });
    await find(/^Km 1, \d+:\d\d a km, [+−]\d+ m/);
    await shot('every-km');
  });

  await step('renamed, here and on the server', async () => {
    await tap('Rename walk');
    await find('Save title');
    await tap((node) => node.type.endsWith('EditText'));
    await sleep(400);
    await shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(30)}`);
    await phone.type('Round the pond', { over: true });
    await tap('Save title');
    await gone('Save title');
    await find('Round the pond');
    await until('the new name on the server', () => [...kept.walks.values()].some(({ title }) => title === 'Round the pond'), 90_000);
    equal(arrived().size, 1, 'walks on the server');
  });

  await step('the share sheet makes its picture, with and without the ends', async () => {
    await tap('Share walk');
    const HIDE = (node) => node.desc === 'Hide start and end' && node.type.endsWith('Switch');
    const picture = /^Walk share card preview for Round the pond/;
    await find(picture, { timeout: 30_000 });
    await find('200 m hidden at each end');
    await shot('share');
    await tap(HIDE);
    await gone('200 m hidden at each end');
    await find(picture, { timeout: 30_000 });
    await sleep(2500);
    await shot('share-whole');
    await tap(HIDE);
    await sleep(2500);
    await tap('Share image');
    await until('the system’s own share sheet', async () => (await phone.nodes()).some(({ pkg }) => pkg && pkg !== APP && /resolver|android|chooser|intent/i.test(pkg) && pkg !== 'com.android.systemui'), 30_000);
    await shot('share-system');
    // The system's sheet takes no back while it still slides in. Two go: that one, then ours.
    const onPage = async () => (await has('Share walk')) && !(await has('Share image'));
    for (let press = 0; press < 5 && !(await onPage()); press++) {
      await phone.back();
      await sleep(1800);
    }
    await gone('Share image');
  });

  await step('deleted only after asking', async () => {
    await press('Delete walk', { room: 20 });
    await find('Delete this walk?');
    await tap(/^cancel$/i);
    await sleep(500);
    await tap('Delete walk');
    await find('Delete this walk?');
    await tap(/^delete$/i, { last: true });
    await find(/^(Start walk|Walks|Maps and health|Your ground)$/);
    await until('it is gone from the server', () => kept.walks.size === 0, 90_000);
    check(!(await has(/^Round the pond, /)), 'and from the list');
    await restart();
    await walkTab();
    await reveal('Every street you walk stays here');
  });

  await step('a start by mistake is asked about, and leaves nothing', async () => {
    await toTop();
    const other = walker(STREETS);
    await startWalk(other);
    await tap('Discard walk');
    await find('Discard this walk?');
    await tap(/^cancel$/i);
    await find(HOLD);
    await sleep(600);
    const button = await find(HOLD);
    await phone.swipe(button.x, button.y, button.x, button.y, 1900);
    await find('No walk yet');
    await tap(/^keep walking$/i);
    await find(HOLD);
    await tap('Discard walk');
    await tap(/^discard$/i, { last: true });
    await find('Start walk');
    await sleep(3000);
    equal(kept.walks.size, 0, 'walks on the server');
  });
}

// ---- No internet, and the app closed on the way ----

async function offline() {
  await setScreen(780, 1688, 320);
  await begin();
  const me = walker(STREETS);

  await step('without internet a walk records, and the strip leads to offline maps', async () => {
    await online(false);
    await startWalk(me);
    await closeNotices();
    await me.go(40);
    await until('the strip', async () => { await me.go(3); return has(/^No internet, so no streets/); }, 60_000);
    await shot('no-internet');
    nearly(await recorded(), me.metres, 0.15, 'recorded');
  });

  await step('the phone closes the app, and nothing is lost', async () => {
    const metres = await recorded();
    await phone.key('KEYCODE_HOME');
    await sleep(800);
    // Not a force stop: this is how the system closes an app.
    await phone.root(`kill -9 ${await phone.pid()}`);
    await sleep(8000);
    await launch();
    await find(isTab('Today'), { timeout: 60_000 });
    await walkTab();
    const kept1 = await find(/ are safe\.$/);
    note(kept1.text);
    nearly(Number(/([\d.]+) km/.exec(kept1.text)[1]) * 1000, metres, 0.12, 'kept');
    await shot('kept');
    await tap('Keep walking');
    await find(HOLD, { timeout: 30_000 });
    await closeNotices();
    await me.go(25);
    nearly(await recorded(), me.metres, 0.2, 'it goes on');
  });

  await step('finished without internet, it is kept on the phone and waits', async () => {
    while (me.metres < 520) await me.go(15);
    await finish();
    await find('Saved');
    await sleep(2500);
    await shot('saved-offline');
    equal(kept.sent.length, 0, 'walks that reached the server');
    await kill();
    await launch();
    await find(isTab('Today'), { timeout: 60_000 });
    await walkTab();
    check(!(await has('Your walk was kept')), 'the recording is over');
    await reveal(/, \d+\.\d\d km, \d+ min$/);
    await toTop();
  });

  await step('a second one, closed by hand and finished from the Walk page', async () => {
    const other = walker(life.streets([[6, 5], [8, 5], [8, 8]]));
    await startWalk(other);
    await other.go(30);
    const metres = await recorded();
    await kill();
    await sleep(3000);
    await launch();
    await find(isTab('Today'), { timeout: 60_000 });
    await walkTab();
    await find('Your walk was kept');
    await tap('Finish');
    await find(/^Moving time: /, { timeout: 40_000 });
    nearly(Number(/[\d.]+/.exec((await find(/^Distance: /)).desc)[0]) * 1000, metres, 0.15, 'saved');
    await back();
  });

  await step('with internet both go to the server, each exactly once', async () => {
    equal(kept.sent.length, 0, 'walks that reached the server before');
    await online(true);
    await phone.key('KEYCODE_HOME');
    await sleep(1500);
    await launch();
    await until('both on the server', () => arrived().size === 2, 120_000);
    // Long enough for another round.
    await sleep(40_000);
    await phone.key('KEYCODE_HOME');
    await sleep(1500);
    await launch();
    await sleep(8000);
    equal(kept.sent.length, 2, 'times a walk was sent');
    equal(kept.walks.size, 2, 'walks on the server');
    await restart();
    await walkTab();
    await reveal('Walks');
    await reveal('Maps and health');
    await sleep(500);
    await shot('both');
  });
}

// ---- The page ----

async function throughPage() {
  await setScreen(780, 1688, 320);
  await begin({ walks: life.lived(), counts: life.stepDays() });
  const word = (count) => count.toLocaleString('en-US');

  await step('how fast it opens with eighteen walks', async () => {
    await restart();
    await sleep(4000);
    const from = Date.now();
    await tap(isTab('Walk'));
    await find(/^(Start walk|Walk anyway)$/);
    note(`open ${Date.now() - from} ms`);
  });

  await step('today against the goal, and the week from Monday', async () => {
    await find('5,960');
    await find('steps, 2,040 to go');
    await find('75% of your goal');
    await shot('page');
    const weekday = (new Date().getUTCDay() + 6) % 7;
    const days = (await phone.nodes()).filter(({ desc }) => /^(Today|\w+day, \w+ \d+), (not yet|not counted|[\d,]+ steps.*)$/.test(desc)).sort((a, b) => a.x - b.x);
    equal(days.length, 7, 'days');
    check(/^Today, /.test(days[weekday].desc), 'today stands on its weekday');
    check(days.slice(weekday + 1).every(({ desc }) => desc.endsWith('not yet')), 'the rest of the week is still to come');
    if (weekday > 0) {
      await tap(days[weekday - 1].desc);
      await find(word(life.COUNTS.at(-2)));
      await find('steps, goal reached');
      await shot('another-day');
      await tap(/^Today, [\d,]+ steps/);
      await find('5,960');
    }
  });

  await step('the tile on All says the same, and outside the bar an arrow leads back to it', async () => {
    const tile = (node) => isTile('Walk')(node) && /5,960 steps.*2,040 to go/.test(node.desc);
    await openAll();
    await until('the same steps on the tile', () => has(tile), 20_000);
    await shot('tile');
    await editBar(['Gym', 'Analytics']);
    await openTile('Walk');
    await find('5,960');
    await shot('outside-the-bar');
    await reveal('Walks stay private to your account.');
    await toTop();
    await tap('Back');
    await until('All again', () => has(isTile('Walk')));
    await life.switchOn();
    await walkTab();
    await toTop();
  });

  await step('the goal is changed in its sheet', async () => {
    await tap('Daily step target 8,000. Change');
    await find('Save target');
    await shot('goal-sheet');
    await tap('6k');
    await tap('Save target');
    await gone('Save target');
    await until('the new goal', async () => (await has('Daily step target 6,000. Change')) && (await has('99% of your goal')));
    await shot('goal-changed');
    await tap('Daily step target 6,000. Change');
    await tap('8k');
    await tap('Save target');
    await gone('Save target');
    await find('steps, 2,040 to go');
  });

  await step('the week’s graph, a finger on it, and thirty days', async () => {
    const graph = /^Steps this week\. /;
    const node = await reveal(graph, { top: 180 });
    note(node.desc);
    await shot('week');
    const box = inDp(node);
    const weekday = (new Date().getUTCDay() + 6) % 7;
    if (weekday > 0) {
      const y = ((box.top + box.bottom) / 2) * view.scale;
      const move = (action, day) => shell(`input motionevent ${action} ${Math.round((box.left + 14 + ((day + 1) / 7) * (box.right - box.left - 68)) * view.scale)} ${Math.round(y)}`);
      await move('DOWN', weekday - 0.1);
      await move('MOVE', weekday - 0.5);
      await move('MOVE', weekday - 1);
      await find(/^steps by \w+day$/);
      await shot('week-finger', 0);
      await move('UP', weekday - 1);
    }
    await find('steps this week');
    await press('30 days');
    await find('steps a day, 30 days');
    await shot('thirty-days');
    await reveal('Goal reached: 15 days, of the last 30');
    await tap((one) => one.desc === 'This week' && one.clickable);
  });

  await step('friends, and the whole leaderboard', async () => {
    await reveal('3rd, Juno, 33,940 steps');
    await find('2nd, 6,270 behind Mira');
    await shot('friends');
    await press('Leaderboard');
    await find('1st, Mira, 46,380 steps');
    await find('5th, Tomo, 12,080 steps');
    await shot('leaderboard');
    await tap((node) => node.desc === 'Last week' && node.clickable);
    await find('2nd, Juno, 47,210 steps');
    await tap((node) => node.desc === 'Global' && node.clickable);
    await find('1st, Ilse V., 88,310 steps');
    await find('Everyone sees your first name, last initial and weekly steps.');
    await shot('leaderboard-global');
    await phone.back();
    await find('Friends');
  });

  await step('your ground: ranges, and a walk that walks again', async () => {
    const card = /^\d+ walks? drawn over each other\./;
    const whole = await reveal(card, { top: 110 });
    note(whole.desc);
    await shot('ground');
    for (const [spoken, unit] of [['Your ground this week', 'km of new streets'], ['Your ground in 30 days', 'km of new streets'], ['All your ground', 'km of streets walked']]) {
      await tap(spoken);
      await find(unit);
    }
    const box = inDp(await find(card));
    await sleep(700);
    for (const [x, y] of [[0.5, 0.6], [0.45, 0.55], [0.55, 0.65], [0.4, 0.7], [0.6, 0.5], [0.35, 0.5], [0.5, 0.45], [0.65, 0.6]]) {
      await phone.tapAt((box.left + (box.right - box.left) * x) * view.scale, (box.top + (box.bottom - box.top) * y) * view.scale);
      await sleep(600);
      if (await has('Open walk')) break;
    }
    await find('Open walk');
    await find('on this walk');
    await sleep(1200);
    await shot('ground-picked', 0);
    await reveal('Earlier walk');
    const before = (await phone.nodes()).map(({ text }) => text).join('|');
    await tap('Earlier walk');
    await until('another walk', async () => (await phone.nodes()).map(({ text }) => text).join('|') !== before);
    await tap('Open walk');
    await find(/^Moving time: /);
    await back('Close this walk');
    await tap('Close this walk');
    await reveal('Walks: 17, since Nov ' + new Date(Date.now() - 47 * 86_400_000).getUTCDate()).catch(() => reveal(/^Walks: 17, since /));
  });

  await step('all walks, a ride, and the one without GPS', async () => {
    await press('All 18 walks');
    const ride = /^Evening ride, .*Looks like a ride$/;
    await reveal(ride);
    await shot('all-walks');
    await tap(ride);
    await find('Not counted as walking');
    await find('too fast for a walk');
    await sleep(3000);
    await shot('ride');
    await tap('It was a walk');
    await gone('It was a walk');
    // The app sends what waits when it comes to the front.
    await sleep(32_000);
    await phone.key('KEYCODE_HOME');
    await sleep(1000);
    await launch();
    await until('the answer on the server', () => [...kept.walks.values()].some(({ title, confirmedWalk }) => title === 'Evening walk' && confirmedWalk), 90_000);
    await back(/^Evening walk, 5\.\d\d km, \d+ min$/);
    check(!(await has(ride)), 'it is a walk now');
    await press(/^Lunch walk, /);
    await find('No GPS on this walk, so no route.');
    await shot('no-route');
    await back(/^Lunch walk, /);
  });

  await step('a finished walk, with what was new', async () => {
    await reveal('Walks');
    await press(/^Long way round, /);
    await find(/^\d\.\d km new to you$/, { timeout: 15_000 });
    await find(/(quicker|slower) than usual$|^your usual pace$/);
    await sleep(4000);
    await shot('finished');
    await reveal(/^With stops: /, { room: 20 });
    await shot('finished-below');
    await back(/^Long way round, /);
  });

  await step('offline maps: saved, and deleted only after asking', async () => {
    await press(/^Offline maps, /);
    await find(/^Up to [\d.]+ (MB|KB)$|^Zoom in/, { timeout: 40_000 });
    await sleep(4000);
    await shot('offline-maps');
    if (await has(/^Zoom in/)) { note('the frame was too large for a download'); }
    else {
      await tap('Download');
      await find('Download offline map?');
      await tap(/^cancel$/i);
      await sleep(500);
      await tap('Download');
      await tap(/^download$/i, { last: true });
      if (await has(/^Downloading, /, 15_000)) await shot('downloading', 0);
      await find(/^Delete /, { timeout: 240_000 });
      await shot('downloaded');
      await tap(/^Delete /);
      await find(/^This offline map will be removed/);
      await tap(/^delete$/i, { last: true });
      await find('None yet', { timeout: 60_000 });
    }
    await phone.back();
    await find('Health Connect');
    await reveal('Walks stay private to your account.');
    await shot('end-of-page');
  });
}

// ---- Somebody new ----

async function first() {
  await setScreen(780, 1688, 320);
  await begin({ allowed: [], world: 'empty' });

  await step('first use: a cover that asks, and a ground that invites', async () => {
    await find('Count your steps');
    await shot('first');
    await reveal('starts today');
    await shot('first-steps');
    await reveal('Every street you walk stays here');
    await shot('first-ground');
    await reveal('Maps and health');
    await toTop();
  });

  await step('location refused: nothing starts, and it says why', async () => {
    await tap('Start walk');
    await find(/^Don.t allow$/i);
    await shot('ask-location');
    await tap(/^Don.t allow$/i);
    await sleep(1500);
    check(await has('Start walk'), 'still on the Walk page');
    check(!(await has('Looking for GPS')), 'no walk began');
  });

  await step('steps refused, then allowed', async () => {
    await tap('Allow step counter');
    await find(/^Don.t allow$/i);
    await tap(/^Don.t allow$/i);
    await sleep(1200);
    await find('Count your steps');
    await tap('Allow step counter');
    await tap(/^Allow$/, { last: true });
    await find('steps, 8,000 to go', { timeout: 20_000 });
    await shot('allowed');
  });

  await step('a weight gives calories', async () => {
    await tap('Calories: Add weight');
    await find('Save weight');
    await tap((node) => node.type.endsWith('EditText'));
    // Not the field's own example, which reads like an empty field.
    await phone.type('71');
    await tap('Save weight');
    await gone('Save weight');
    await find('Calories: ~0');
  });

  await step('location taken away during a walk: the strip gives it back', async () => {
    await life.allow();
    await restart();
    await walkTab();
    const me = walker(STREETS);
    await startWalk(me);
    await me.go(20);
    // Android closes an app whose permission is taken away, which is the worst that can happen here.
    await shell(`pm revoke ${APP} android.permission.ACCESS_FINE_LOCATION; pm revoke ${APP} android.permission.ACCESS_COARSE_LOCATION`);
    await sleep(3000);
    await launch();
    await find(isTab('Today'), { timeout: 60_000 });
    await walkTab();
    await find('Your walk was kept');
    await life.allow();
    await tap('Keep walking');
    await find(HOLD, { timeout: 30_000 });
    await me.go(15);
    nearly(await recorded(), me.metres, 0.3, 'nothing was lost');
    await finish();
    await until('on the server', () => arrived().size === 1, 90_000);
  });
}

// ---- Hundreds of walks ----

async function many() {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const town = Array.from({ length: 288 }, (_, index) => {
    const corners = [];
    let [i, j] = [6, 8];
    for (let turn = 0; turn < 12; turn++) {
      if (turn % 2) j = Math.max(0, Math.min(13, j + Math.round(random() * 6 - 3)));
      else i = Math.max(0, Math.min(14, i + Math.round(random() * 6 - 3)));
      corners.push([i, j]);
    }
    return life.walk(100 + index, index % 3 ? 'Morning walk' : 'Evening walk', 1 + index, 480 + (index % 9) * 60, life.streets(corners), 690 + (index % 11) * 9);
  });
  const away = Array.from({ length: 12 }, (_, index) => life.walk(500 + index, 'In another town', 100 + index, 700, life.streets(index % 2 ? [[8, 8], [8, 5]] : [[4, 8], [4, 10], [8, 10]]), 720, {}, life.LONDON));
  await setScreen(780, 1688, 320);
  await begin({ walks: [...town, ...away], counts: life.stepDays() });

  await step('300 walks arrive', async () => {
    await until('all of them', async () => { await reveal(/^(Show 30 more of \d+|All \d+ walks)$/); return has('Show 30 more of 300'); }, 240_000);
    await sleep(5000);
  });

  await step('the page opens fast with them', async () => {
    const times = [];
    for (let round = 0; round < 3; round++) {
      await restart();
      await sleep(4000);
      await shell(`dumpsys gfxinfo ${APP} reset > /dev/null`);
      const from = Date.now();
      await tap(isTab('Walk'));
      await find('Start walk');
      times.push(Date.now() - from);
      await reveal(/^\d+ walks? drawn over each other\./, { top: 110 });
      const frames = await shell(`dumpsys gfxinfo ${APP} | grep -E "Total frames|Janky frames:|90th percentile|99th percentile" | head -n 4`);
      note(`open ${times.at(-1)} ms, ${frames.trim().replaceAll('\n', ', ').replace(/\s+/g, ' ')}`);
    }
    await shot('many-ground');
    check(Math.min(...times) < 4000, `it opened in ${Math.min(...times)} ms`);
  });

  await step('two far apart places, the one with most walks first', async () => {
    await find(/^288 walks drawn/);
    await find('Place 1 of 2. Show the next one');
    await tap('Place 1 of 2. Show the next one');
    await find(/^12 walks drawn/);
    await shot('second-place');
    await tap('Place 2 of 2. Show the next one');
    await find(/^288 walks drawn/);
  });

  await step('the list grows by thirty', async () => {
    await press('Show 30 more of 300');
    await sleep(1500);
    await reveal('Show 30 more of 300');
    await shot('many-list');
  });
}

// ---- How it looks ----

async function pictures(name, me, { all = true } = {}) {
  await toTop();
  await sleep(800);
  await shot(`${name}_walk`);
  await reveal(/^Steps this week\. /, { top: 150 });
  await shot(`${name}_steps`);
  await press('30 days');
  await shot(`${name}_month`);
  await tap((node) => node.desc === 'This week' && node.clickable);
  await reveal(/^\d+ walks? drawn over each other\./, { top: 110 });
  await shot(`${name}_ground`);
  await reveal('Walks', { top: 60, room: view.height * 0.5 });
  await shot(`${name}_walks`);
  await reveal('Walks stay private to your account.');
  await shot(`${name}_end`);
  await reveal('Walks', { top: 60, room: view.height * 0.5 });
  await press(/^Long way round, /);
  await find(/ km new to you$/, { timeout: 15_000 });
  await sleep(5000);
  await shot(`${name}_finished`);
  await reveal(/^With stops: /, { room: 20 });
  await shot(`${name}_finished-below`);
  await back(/^Long way round, /);
  await reveal('Leaderboard');
  await tap('Leaderboard');
  await find('1st, Mira, 46,380 steps');
  await shot(`${name}_leaderboard`);
  await phone.back();
  await find('Friends');
  if (all) {
    await press(/^Offline maps, /);
    await find(/^Up to |^Zoom in/, { timeout: 40_000 });
    await sleep(5000);
    await shot(`${name}_maps`);
    await phone.back();
    await find('Health Connect');
  }
  await toTop();
  await tap('Start walk');
  for (let look = 0; look < 20 && !(await has(/^Ready$/, 1000)); look++) await me.stand(3);
  await sleep(5000);
  await shot(`${name}_ready`);
  await tap(/^Start$/);
  await find(HOLD, { timeout: 20_000 });
  await closeNotices();
  await me.go(45);
  await shot(`${name}_recording`);
  const [button, pause] = [inDp(await find(HOLD)), inDp(await find('Pause'))];
  check(button.bottom < view.height && pause.bottom < view.height && button.bottom - button.top > 48, 'both buttons are wholly on the screen');
  if (all) {
    await me.stand(40);
    await has(/Paused by itself$/, 20_000);
    await shot(`${name}_standing`);
  }
  await tap('Back to Walk');
  await find(/^(Walking now|Paused by itself), /);
  await shot(`${name}_while-recording`);
  await tap(/^(Walking now|Paused by itself), /);
  await finish();
  await sleep(4000);
  await shot(`${name}_saved`);
  // The next pictures start from the same walks.
  await press('Delete walk', { room: 20 });
  await tap(/^delete$/i, { last: true });
  await sleep(1500);
  await restart();
  await walkTab();
  check(!(await has('Your walk was kept')), 'the saved walk does not come back');
}
const wear = async (look) => {
  await setLook(look);
  await walkTab();
};
const LIVED = () => ({ walks: life.lived(), counts: life.stepDays() });

const looks = (you) => async () => {
  await setScreen(780, 1688, 320);
  await begin(LIVED());
  for (const dark of [true, false]) {
    const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
    await step(name, async () => {
      await wear({ dark, you });
      await pictures(name, walker(STREETS));
    });
  }
};

async function sizes() {
  await setScreen(780, 1688, 320);
  await begin(LIVED());
  await wear({ dark: true, you: true });
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await step(name, async () => {
      await setScreen(...size);
      await restart();
      await walkTab();
      await pictures(name, walker(STREETS), { all: false });
    });
  }
}

async function text() {
  await setScreen(780, 1688, 320);
  await begin(LIVED());
  await wear({ dark: true, you: true });
  await shell('settings put system font_scale 1.3');
  await sleep(2500);
  for (const [name, ...size] of [['small-360x640_font-1.3', 720, 1280, 320], ['narrow-320x640_font-1.3', 640, 1280, 320], ['390_font-1.3', 780, 1688, 320]]) {
    await step(name, async () => {
      await setScreen(...size);
      await restart();
      await walkTab();
      await pictures(name, walker(STREETS), { all: false });
    });
  }
  await shell('settings put system font_scale 1.0');
}

await run({ record, offline, page: throughPage, first, many, you: looks(true), plain: looks(false), sizes, text });
