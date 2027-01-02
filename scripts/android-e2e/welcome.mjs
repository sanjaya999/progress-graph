// The walkthrough on the emulator, one part per emulator: `turn` goes through it in every way and touches
// what can be touched, `who` is about who sees it and where it was left, `goals` saves the picks in good and
// bad weather. `looks` and `sizes` take the pictures, `smooth` films the page turns and counts the frames.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { check, connect, disconnect, equal, finger, inDp, isTab, note, page as openPage, reveal, run, setScreen, signIn, step, stroke, until, view } from './driver.mjs';
import { frames, record, stills } from './film.mjs';
import * as phone from './phone.mjs';
import { ask, door, setWorld, user, writes } from './world.mjs';

const { APP, OUT, find, gone, has, kill, launch, openLink, root, shell, shot, sleep, tap } = phone;

const DESIGN = [780, 1688, 320];
const PAGES = ['goal', 'gym', 'food', 'walk', 'days', 'friends', 'rest', 'truth', 'start'];
const TITLES = {
  goal: 'Tick a goal. Your line moves.', gym: 'Log a set. See what it trained.', food: 'Food and water fill up as you go.', walk: 'Go for a walk. It draws the way.',
  days: 'See which days go best.', friends: 'Friends see your line, never your goals.', rest: 'And the rest, when you want it.', truth: 'Some of it never leaves your phone.', start: 'Now start your own line.',
};
const IDEAS = ['Drink 2.5 L of water', 'Walk 20 minutes', 'Read 10 pages', 'Stretch 10 minutes', 'Lights out by 11 PM', 'No phone in bed'];

// ---- The phone's own memory of the app ----

const STORE = `/data/data/${APP}/databases/RKStorage`;
const sql = (line) => root(`sqlite3 ${STORE} ${phone.quoted(line)}`);
/** Writes the app's stored values while it is closed. */
async function keep(values) {
  await kill();
  const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;
  const answer = await sql(Object.entries(values).map(([key, value]) => (value === null ? `delete from catalystLocalStorage where key = ${quote(key)};` : `insert or replace into catalystLocalStorage values (${quote(key)}, ${quote(value)});`)).join(' '));
  if (/error|not found|inaccessible/i.test(answer)) throw new Error(`The store cannot be written: ${answer.trim()}`);
}
const stored = async (key) => (await sql(`select value from catalystLocalStorage where key = '${key}';`)).trim();
const RECORD = `pg.welcome:${user.id}`;

// ---- Coming in ----

/** The app as on a phone that never had it. */
async function fresh() {
  await kill();
  await shell(`pm clear ${APP}`);
  await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
  await setWorld('empty');
  writes.length = 0;
  Object.assign(door, { google: false, fail: () => false, lose: () => false });
}
const field = (index) => phone.focus(async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'))[index]);
async function register() {
  user.createdAt = new Date().toISOString();
  await launch();
  await tap(/Create an account/, { timeout: 60_000 });
  await find('Create account');
  await field(1);
  await phone.type(user.email);
  await field(2);
  await phone.type(randomBytes(12).toString('hex')).catch(() => { throw new Error('Could not fill password'); });
  await phone.key('KEYCODE_ENTER');
}
/** A new account, on the first page, once it has built up. A busy emulator can type an address wrongly, which has nothing to do with this. */
async function newcomer() {
  for (let left = 2; ; left--) {
    await fresh();
    try {
      await register();
      await on('goal', 60_000);
      return sleep(2500);
    } catch (error) {
      if (!left) throw error;
      console.log(`${error.message}; once more`);
    }
  }
}

/** The page in front: its headline is the only one that is read out, and stands at the edge. */
const titled = (page) => (node) => node.desc === TITLES[page] && Math.abs(inDp(node).left - 24) < 3;
const on = (page, timeout = 15_000) => find(titled(page), { timeout });
async function next(page) {
  await tap('Next');
  await on(page);
  await sleep(900);
}
/** Opens the app on a page, as if it had been left there. */
async function leftAt(page, more = {}) {
  await keep({ [RECORD]: JSON.stringify({ began: Date.now(), page, picks: [], own: [], saved: [], ...more }) });
  await launch();
  await on(page, 60_000);
  await sleep(1500);
}
const today = async () => {
  await find(isTab('Today'), { timeout: 30_000 });
  await gone(/^(Next|Skip)$/);
  await sleep(1200);
};
const swipeBy = (share, moves = 8, y = 0.45) => shell(stroke(view.width * (0.5 + share / 2), view.height * y, view.width * (0.5 - share / 2), view.height * y, moves));

// ---- turn: every way through it, and everything to touch ----

async function turn() {
  await setScreen(...DESIGN);
  await step('a new account comes to the first page', async () => {
    await fresh();
    await launch();
    await find('Continue offline', { timeout: 60_000 });
    await shot('sign-in on a new phone');
    await register();
    await on('goal', 60_000);
    await sleep(2500);
    await shot('goal');
    check(!(await has(isTab('Plans'))), 'nothing of the app is there yet');
  });

  await step('the goal is ticked and taken back', async () => {
    await find('43 more to reach 200');
    await tap('Done: Read a book');
    await find('35 more to reach 200');
    await find('165, 65 more so far');
    await shot('goal-done');
    await tap('Done: Read a book');
    await find('43 more to reach 200');
  });

  await step('sets and muscles', async () => {
    await next('gym');
    await find('Bench press');
    await tap('Set 2');
    await find('Set 2, done');
    await find(/^Body, front\. Trained: Chest/);
    await shot('gym');
    const body = inDp(await find(/^Body, front/));
    await phone.tapAt((body.left + (body.right - body.left) * 0.38) * view.scale, (body.top + (body.bottom - body.top) * 0.55) * view.scale);
    await find('Front squat');
    await shot('gym-quads');
    await tap('Set 1, done');
    await gone('Set 1, done');
  });

  await step('water and food', async () => {
    await next('food');
    await find('1,000');
    await tap('Add 250 ml of water');
    await find('1,250');
    await find('870 kcal left');
    await tap(/^Eat Lentil rice/);
    await find('550 kcal left');
    await sleep(900);
    await shot('food-more');
    for (let glass = 0; glass < 5; glass++) { await tap('Add 250 ml of water'); await sleep(200); }
    await find('2,500');
    await sleep(900);
    await shot('food-full');
  });

  await step('the walk, and a day on the map', async () => {
    await next('walk');
    await shot('walk');
    await next('days');
    await find('Best: Tuesday');
    await shot('days');
    const grid = inDp(await find(/^Ten weeks of days/));
    const square = (grid.right - grid.left) / 10;
    const at = [grid.left + 3.5 * square, grid.top + 1.5 * square].map((dp) => dp * view.scale);
    await phone.tapAt(...at);
    await find('Tue, Nov 17');
    await shot('days-one');
    await phone.tapAt(...at);
    await find('Best: Tuesday');
  });

  await step('what the server sees', async () => {
    await next('friends');
    await shot('friends');
    await tap('See it as our server does');
    await find('Who and when, never what');
    await find(/^On our server: /);
    await sleep(600);
    await shot('friends-server');
    await tap('See it as our server does');
    await find('Tap to see it');
  });

  await step('the vault and the assistant', async () => {
    await next('rest');
    await shot('rest');
    await tap(/^Vault: .*Locked$/);
    await find('Opens with your lock');
    await tap(/^Assistant, .*log 290 kcal/);
    await find(/^Assistant, .*: logged/);
    await sleep(500);
    await shot('rest-touched');
  });

  await step('without the internet', async () => {
    await next('truth');
    await shot('truth');
    await tap((node) => node.desc === 'Internet');
    await find('No internet? Keep going.');
    await find('Still works');
    await sleep(900);
    await shot('truth-off');
    await tap((node) => node.desc === 'Internet');
    await on('truth');
  });

  await step('goals are picked, and the line grows', async () => {
    await next('start');
    await find('Go to Today');
    await shot('start');
    for (const title of [IDEAS[0], IDEAS[1], IDEAS[4]]) await tap(title);
    await find('Start with 3 goals');
    await find('115');
    await sleep(400);
    await shot('start-picked');
    check(!(await has('Skip')), 'there is nothing left to skip');
  });

  await step('back, page by page', async () => {
    for (const page of ['truth', 'rest', 'friends']) {
      await phone.back();
      await on(page);
      await sleep(500);
    }
  });

  await step('flicks go one page, each way', async () => {
    await swipeBy(0.7, 10);
    await on('rest');
    await sleep(900);
    await swipeBy(-0.7, 10);
    await on('friends');
    await sleep(900);
  });

  await step('a short quick flick is enough', async () => {
    // Sent by one process, so that it is as quick as a finger. A busy emulator may still miss it.
    const y = Math.round(view.height * 0.3 * view.scale);
    for (let left = 2; ; left--) {
      await shell(`input swipe ${Math.round(view.width * 0.7 * view.scale)} ${y} ${Math.round(view.width * 0.35 * view.scale)} ${y} 90`);
      if (await has(titled('rest'), 5000)) break;
      if (!left) throw new Error('A short flick does not turn the page');
      console.log('The flick was missed; once more');
    }
    await sleep(900);
    await phone.back();
    await on('friends');
    await sleep(900);
  });

  await step('a flick straight after Next counts too', async () => {
    const at = await find('Next');
    const back = stroke(view.width * 0.2, view.height * 0.3, view.width * 0.8, view.height * 0.3, 4);
    await shell(`input tap ${at.x} ${at.y}; ${back}`);
    await on('friends');
    await sleep(900);
  });

  await step('the phone’s own gesture at the edge goes one page back', async () => {
    await shell(`input swipe 2 ${Math.round(view.height * 0.5 * view.scale)} ${Math.round(view.width * 0.5 * view.scale)} ${Math.round(view.height * 0.5 * view.scale)} 220`);
    await on('days');
    await sleep(700);
    await next('friends');
  });

  await step('a finger that lets go early falls back, one past the half goes on', async () => {
    const held = async (share) => {
      const y = view.height * 0.4;
      await finger('DOWN', view.width * 0.8, y);
      for (let move = 1; move <= 8; move++) await finger('MOVE', view.width * (0.8 - (share * move) / 8), y);
      // Still at the end, so nothing is thrown.
      for (let move = 0; move < 3; move++) { await sleep(120); await finger('MOVE', view.width * (0.8 - share), y); }
      await finger('UP', view.width * (0.8 - share), y);
      await sleep(1200);
    };
    await held(0.3);
    await on('friends');
    await held(0.68);
    await on('rest');
  });

  await step('a touch of Next while it still turns counts', async () => {
    const at = await find('Next');
    await shell(`input tap ${at.x} ${at.y}; input tap ${at.x} ${at.y}`);
    await on('start');
    await sleep(600);
  });

  await step('the small line leads to any page', async () => {
    const line = inDp(await find(/^Part 9 of 9/));
    await phone.tapAt((line.left + 14) * view.scale, line.y * view.scale);
    await on('goal');
    await find(/^Part 1 of 9/);
    await sleep(900);
    await shot('back-at-the-start');
  });

  await step('skip leads to the goals', async () => {
    await tap('Skip');
    await on('start');
    await sleep(1200);
    await shot('skipped');
    await find('Start with 3 goals');
  });

  await step('a goal of my own, with the keyboard up', async () => {
    await tap('Write your own goal');
    await sleep(1200);
    await phone.type('Call my sister');
    await shot('writing');
    await tap('Add this goal');
    await phone.back();
    await find('Start with 4 goals');
    await find('Call my sister');
    await sleep(600);
    await shot('written');
  });

  await step('and out to Today', async () => {
    await tap('Start with 4 goals');
    await today();
    await shot('today');
    for (const title of [IDEAS[0], IDEAS[1], IDEAS[4], 'Call my sister']) await reveal(new RegExp(title.replace('.', '\\.')));
  });
}

// ---- who: who sees it, and where it was left ----

async function offline(again = false) {
  await launch();
  await tap('Continue offline', { timeout: 60_000 });
  await find('Your name (optional)');
  await sleep(600);
  const button = (node) => (again ? /^Continue as /.test(node.text) : node.text === 'Continue offline') && inDp(node).y > view.height * 0.45;
  await tap(button, { last: true });
}
/** Google's sign-in up to the browser, whose way back the script takes itself. */
async function google(createdAt) {
  door.google = true;
  user.createdAt = createdAt();
  await launch();
  await tap('Continue with Google', { timeout: 60_000 });
  await sleep(3000);
  user.createdAt = createdAt();
  await openLink('progressgraph-staging://auth/callback#token=made-up');
}
const nothingOfIt = async () => {
  await find(isTab('Today'), { timeout: 60_000 });
  await sleep(1500);
  check(!(await has('Next')) && !(await has(TITLES.goal)), 'the walkthrough is not shown');
};

async function who() {
  await setScreen(...DESIGN);
  await step('an old account never sees it', async () => {
    await fresh();
    user.createdAt = '2026-01-01T08:00:00.000Z';
    await signIn();
    await nothingOfIt();
    equal(await stored(RECORD), '', 'nothing of it is kept');
    await kill();
    await launch();
    await nothingOfIt();
  });

  await step('closed half way, it comes back to the same page with the picks', async () => {
    await newcomer();
    await next('gym');
    await next('food');
    await sleep(500);
    await kill();
    await launch();
    await on('food', 60_000);
    await tap('Skip');
    await on('start');
    await tap(IDEAS[2]);
    await find('Start with 1 goal');
    await sleep(500);
    await kill();
    await launch();
    await on('start', 60_000);
    await find('Start with 1 goal');
  });

  await step('a link waits under it, and the app is there after it', async () => {
    await leftAt('goal');
    await openLink('progressgraph-staging:///profile');
    await sleep(2500);
    await on('goal');
    await tap('Skip');
    await on('start');
    await tap('Go to Today');
    await find('Sign in on a computer', { timeout: 30_000 });
    await shot('the-link-after-it');
    await phone.back();
    await today();
  });

  await step('a link that opens the app half way waits too', async () => {
    await leftAt('walk');
    await kill();
    await openLink('progressgraph-staging:///reminders');
    await on('walk', 60_000);
    await tap('Skip');
    await on('start');
    await tap('Go to Today');
    await find(/^Reminders$/, { timeout: 30_000 });
    await shot('the-page-after-it');
  });

  await step('once over, it never comes back', async () => {
    equal(await stored(RECORD), '', 'nothing of it is kept');
    await kill();
    await launch();
    await nothingOfIt();
  });

  await step('back on the first page leads out of it', async () => {
    await newcomer();
    await phone.back();
    await today();
    equal(await stored(RECORD), '', 'nothing of it is kept');
    await find('No goals yet');
  });

  await step('the tour again from Profile', async () => {
    await openPage('profile', 'Sign in on a computer');
    await reveal('See the tour again', { top: 90, bottom: view.height - 40 });
    await tap('See the tour again');
    await on('goal');
    await sleep(2500);
    await find('Close');
    for (const page of PAGES.slice(1, -1)) await next(page);
    await sleep(600);
    await shot('again-last');
    await tap('Done');
    await today();
    check(!(await has('Sign in on a computer')), 'Profile is closed');
    equal(writes.filter(([, path]) => path === '/goals').length, 0, 'goals written by the tour');
    await openPage('profile', 'Sign in on a computer');
    await reveal('See the tour again', { top: 90, bottom: view.height - 40 });
    await tap('See the tour again');
    await on('goal');
    await sleep(1500);
    await tap('Close');
    await today();
  });

  await step('an account that Google made just now sees it', async () => {
    await fresh();
    await google(() => new Date().toISOString());
    await on('goal', 60_000);
  });

  await step('an old account that comes by Google does not', async () => {
    await fresh();
    await google(() => '2026-03-01T08:00:00.000Z');
    await nothingOfIt();
  });

  await step('offline for the first time sees its own edition', async () => {
    await fresh();
    await offline();
    await on('goal', 60_000);
    await sleep(2500);
    for (const page of ['gym', 'food', 'walk', 'days', 'rest']) await next(page);
    await shot('offline-rest');
    await tap('Next');
    await find('All of it stays on your phone.');
    await sleep(900);
    await shot('offline-truth');
    await tap('Next');
    await on('start');
    await tap(IDEAS[3]);
    await tap('Start with 1 goal');
    await today();
    await reveal(/Stretch 10 minutes/);
    await shot('offline-today');
    equal(writes.length, 0, 'things sent to the server');
  });

  await step('offline again does not', async () => {
    await kill();
    await launch();
    await nothingOfIt();
    await reveal(/Stretch 10 minutes/);
  });
}

// ---- goals: each pick once, whatever happens ----

const posted = () => writes.filter(([method, path]) => method === 'POST' && path === '/goals').map(([, , body]) => body.title);
const onServer = async () => (await ask('/goals')).goals.map((goal) => goal.title).sort();
const PICKS = [IDEAS[0], IDEAS[2], IDEAS[5]];
async function picked() {
  await newcomer();
  await tap('Skip');
  await on('start');
  await sleep(900);
  for (const title of PICKS) await tap(title);
  await find('Start with 3 goals');
}
const same = (actual, expected, what) => equal(JSON.stringify([...actual].sort()), JSON.stringify([...expected].sort()), what);

async function goals() {
  await setScreen(...DESIGN);
  await step('two quick taps save each goal once', async () => {
    await picked();
    const at = await find('Start with 3 goals');
    await shell(`input tap ${at.x} ${at.y}; input tap ${at.x} ${at.y}`);
    await today();
    same(posted(), PICKS, 'sent');
    same(await onServer(), PICKS, 'on the server');
    const [, , body] = writes.find(([, path]) => path === '/goals');
    check(body.cadence === 'daily' && body.weight === 5, 'daily, and medium');
    for (const title of PICKS) await reveal(new RegExp(title.replace('.', '\\.')));
    await shot('today');
  });

  await step('one fails, and another try saves only the rest', async () => {
    await picked();
    door.fail = (method, path, body) => method === 'POST' && path === '/goals' && body.title === IDEAS[2];
    await tap('Start with 3 goals');
    await find('1 of 3 are saved. Try again for the rest.');
    await shot('one-failed');
    await find(`${IDEAS[0]}, saved`);
    await kill();
    await launch();
    await on('start', 60_000);
    await find('Start with 3 goals');
    door.fail = () => false;
    await tap('Start with 3 goals');
    await today();
    same(await onServer(), PICKS, 'on the server');
    same(posted(), PICKS, 'sent and taken');
  });

  await step('an answer that is lost on the way makes no second goal', async () => {
    await picked();
    let lost = 0;
    door.lose = (method, path) => method === 'POST' && path === '/goals' && ++lost === 2;
    await tap('Start with 3 goals');
    // Android may send it again by itself, without a word.
    const end = await find((node) => node.desc === 'Try again' || isTab('Plans')(node), { timeout: 40_000 });
    await shot('answer-lost');
    if (end.desc === 'Try again') await tap('Try again');
    await today();
    note(`sent: ${posted().join(', ')}`);
    check(lost > 1, 'an answer was lost');
    same(await onServer(), PICKS, 'on the server');
  });

  await step('no internet keeps the picks, and trying again with it saves them', async () => {
    await picked();
    await disconnect();
    await tap('Start with 3 goals');
    await find('No internet, so they are not saved yet. Your picks stay here.', { timeout: 40_000 });
    await shot('no-internet');
    await tap('Try again');
    await sleep(1500);
    await find('Try again', { timeout: 40_000 });
    same(await onServer(), [], 'on the server');
    await connect();
    await tap('Try again');
    await today();
    same(await onServer(), PICKS, 'on the server');
  });

  await step('with no internet there is still a way out', async () => {
    await picked();
    await disconnect();
    await tap('Start with 3 goals');
    await find('Try again', { timeout: 40_000 });
    await tap('Skip');
    await today();
    await connect();
    same(await onServer(), [], 'on the server');
  });
}

// ---- The pictures ----

const LOOKS = { 'dark-you': ['dark', 'true'], 'light-you': ['light', 'true'], 'plain-dark': ['dark', 'false'], 'plain-light': ['light', 'false'] };
async function wear(name) {
  const [theme, you] = LOOKS[name];
  await keep({ 'pg.theme': theme, 'pg.materialYou': you });
}
/** Every page as it opens, and the last with picks. */
async function everyPage(name, { touch = false } = {}) {
  await leftAt('goal');
  await sleep(1800);
  await shot(`${name}_goal`, 300);
  for (const page of PAGES.slice(1)) {
    await next(page);
    if (touch && page === 'gym') await tap('Set 2');
    await shot(`${name}_${page}`, 500);
    if (page === 'friends') { await tap('See it as our server does'); await shot(`${name}_friends-server`, 800); }
    if (page === 'truth') { await tap((node) => node.desc === 'Internet'); await shot(`${name}_truth-off`, 1000); await tap((node) => node.desc === 'Internet'); await sleep(600); }
  }
  for (const title of [IDEAS[0], IDEAS[1]]) await tap(title);
  // On a small phone the rest lies under the button.
  await shell(stroke(view.width / 2, view.height * 0.6, view.width / 2, view.height * 0.35, 8));
  await sleep(700);
  await tap(IDEAS[4]);
  await find('Start with 3 goals');
  await shot(`${name}_start-end`, 500);
  await shell(stroke(view.width / 2, view.height * 0.5, view.width / 2, view.height * 0.85, 8));
  await shot(`${name}_start-picked`, 900);
}

async function looks() {
  await setScreen(...DESIGN);
  await newcomer();
  for (const name of Object.keys(LOOKS)) {
    await step(name, async () => {
      await wear(name);
      await everyPage(name, { touch: true });
    });
  }
  await step('half way through each turn, held by a finger', async () => {
    await wear('dark-you');
    for (const page of PAGES.slice(0, -1)) {
      await leftAt(page);
      const at = PAGES.indexOf(page);
      if (at === 0) await sleep(2000);
      const y = view.height * 0.3;
      // Clear of the edge, which is the phone's own.
      const edge = view.width * 0.9;
      await finger('DOWN', edge, y);
      let now = edge;
      for (const part of [0.25, 0.5, 0.75]) {
        // The first few dp are the finger's slop.
        const to = edge - 8 - part * view.width;
        for (; now > to; now -= 30) await finger('MOVE', Math.max(now, to), y);
        await finger('MOVE', to, y);
        now = to;
        await shot(`between_${at + part}`, 500);
      }
      await finger('UP', now, y);
      await sleep(600);
    }
  });
}

async function sizes() {
  await setScreen(...DESIGN);
  await newcomer();
  await wear('dark-you');
  for (const [name, size, scale] of [['360x640', [720, 1280, 320], 1], ['320x640', [640, 1280, 320], 1], ['text-1.3', DESIGN, 1.3], ['360x640-text-1.3', [720, 1280, 320], 1.3]]) {
    await step(name, async () => {
      await kill();
      await shell(`settings put system font_scale ${scale}`);
      await setScreen(...size);
      await everyPage(name);
    });
  }
  await shell('settings put system font_scale 1.0');
  await step('with the phone’s animations off a page is simply there', async () => {
    await kill();
    await setScreen(...DESIGN);
    await shell('settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put global window_animation_scale 0');
    await leftAt('goal');
    await shot('still_goal');
    await tap('Done: Read a book');
    await find('35 more to reach 200');
    await shot('still_goal-done', 200);
    await tap('Next');
    await on('gym');
    await swipeBy(0.5);
    await on('food');
    await shot('still_food', 200);
    await swipeBy(-0.5);
    await on('gym');
    await phone.back();
    await on('goal');
    await tap('Skip');
    await on('start');
    await shot('still_start', 200);
    await tap('Go to Today');
    await today();
    await shell('settings put global transition_animation_scale 1; settings put global animator_duration_scale 1; settings put global window_animation_scale 1');
  });
}

// ---- smooth: how the turns run ----

const middle = (list, part) => Math.round([...list].sort((x, y) => x - y)[Math.min(list.length - 1, Math.floor(list.length * part))] * 10) / 10;
/**
 * The frames of a task. What the app itself does in a frame is `app`: from the first work until the drawing is
 * handed over. The rest is the graphics card's, which this emulator does not have: its processor draws.
 */
async function measured(name, task) {
  const seen = new Map();
  const read = async () => {
    const text = await shell(`dumpsys gfxinfo ${APP} framestats`);
    for (const block of text.split('---PROFILEDATA---').filter((_, index) => index % 2)) {
      const [head, ...rows] = block.trim().split('\n').map((line) => line.split(','));
      const at = (row, column) => Number(row[head.indexOf(column)]) / 1e6;
      for (const row of rows) {
        if (row[0] !== '0') continue;
        seen.set(row[head.indexOf('IntendedVsync')], { app: at(row, 'SyncQueued') - at(row, 'HandleInputStart'), card: at(row, 'FrameCompleted') - at(row, 'SyncStart') });
      }
    }
  };
  await shell(`dumpsys gfxinfo ${APP} reset`);
  await task(read);
  const [app, card] = ['app', 'card'].map((part) => [...seen.values()].map((frame) => frame[part]));
  const found = { frames: seen.size, app: [0.5, 0.9, 0.95, 0.99].map((part) => middle(app, part)), card: [0.5, 0.9, 0.95].map((part) => middle(card, part)) };
  note(`${name}: ${found.frames} frames; the app's part of one takes ${found.app.join(' / ')} ms at 50, 90, 95 and 99 of 100, the drawing ${found.card.join(' / ')} ms`);
  return found;
}

async function smooth() {
  await setScreen(...DESIGN);
  await newcomer();
  await wear('dark-you');
  const found = {};
  const forward = async (read = () => {}) => { for (const page of PAGES.slice(1)) { await tap('Next'); await sleep(700); await read(); await on(page); } };
  const flicked = async (read = () => {}) => { for (let at = PAGES.length - 2; at >= 0; at--) { await swipeBy(-0.6, 10); await sleep(700); await read(); await on(PAGES[at]); } };
  await step('frames of Next, flicks and a page at rest', async () => {
    await leftAt('goal');
    await sleep(2000);
    found.next = await measured('Next through all pages', forward);
    found.flicks = await measured('flicks back through all pages', flicked);
    found.again = await measured('Next once more', forward);
  });
  await step('the same for the app’s own pages, to compare', async () => {
    await tap('Go to Today');
    await today();
    await tap(isTab('Plans'));
    await sleep(1500);
    found.plans = await measured('Plans: between Daily, Weekly and Monthly', async (read) => { for (let time = 0; time < 3; time++) { for (const way of [0.6, 0.6, -0.6, -0.6]) { await swipeBy(way, 10, 0.62); await sleep(700); await read(); } } });
    writeFileSync(join(OUT, 'frames.json'), JSON.stringify(found, null, 1));
  });
  await step('the turns on film never go dark, and never stand still half way', async () => {
    await leftAt('goal');
    await sleep(2000);
    const file = await record('turns', async () => { await forward(); await flicked(); });
    let before = 0;
    const gaps = [];
    const all = [];
    for await (const frame of frames(file)) {
      if (frame.index) gaps.push(frame.time - before);
      before = frame.time;
      // The stage lies under every page: three places that are never all covered by something dark.
      const [red, green, blue] = frame.at(Math.round(frame.width * 0.5), Math.round(frame.height * 0.07));
      all.push([red, green, blue].join());
    }
    const moving = gaps.filter((gap) => gap < 0.2).sort((a, b) => a - b);
    note(`${all.length} frames; while it moves one every ${(moving[moving.length >> 1] * 1000).toFixed(0)} ms at the middle, ${(moving[Math.floor(moving.length * 0.95)] * 1000).toFixed(0)} ms at 95 of 100`);
    const black = all.filter((color) => color === '0,0,0').length;
    equal(black, 0, 'black frames');
    await stills(file, 'turns', Array.from({ length: 12 }, (_, index) => Math.floor((all.length * (index + 0.5)) / 12)));
  });
  await step('the opening and the way out on film', async () => {
    await keep({ [RECORD]: JSON.stringify({ began: Date.now(), page: 'goal', picks: [], own: [], saved: [] }) });
    await record('opening', async () => { await launch(); await on('goal', 60_000); await sleep(2500); });
    await tap('Skip');
    await on('start');
    await sleep(900);
    await tap(IDEAS[0]);
    await record('out', async () => { await tap('Start with 1 goal'); await today(); });
  });
}

await run({ turn, who, goals, looks, sizes, smooth });
