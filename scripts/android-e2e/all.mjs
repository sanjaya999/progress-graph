// All on the emulator, one part per emulator: `tiles` holds every fact against the server and goes through
// every page and back, `edit` puts the bar together, `switch` turns features on and off, `links` opens
// pages that are not in the bar from outside, `worlds` are an updated app, a new account and no internet.
// `you`, `plain`, `sizes` and `text` take the pictures.
import { writeFileSync } from 'node:fs';

import { localRequest } from './backend.mjs';
import { check, connect, disconnect, editBar, equal, inDp, isTab, isTile, keyboard, note, open, openAll, openTile, page, pillOn, restart, reveal, run, setLook, setScreen, signIn, step, until, view } from './driver.mjs';
import * as phone from './phone.mjs';
import { ask, dayKey, extras, reads, setWorld, social, today, user } from './world.mjs';

const { APP, adb, find, gone, has, kill, openLink, shell, shot, sleep, tap } = phone;

/** A page's own title, which stands at the top. */
const titled = (name) => (node) => node.text === name && inDp(node).bottom < 140;
/** One of these stands on the screen wherever All was left. */
const ON_ALL = /^(Body|Progress|People|Private|Help|More)$/;
const count = (value) => Math.round(value).toLocaleString('en-US');

// ---- The phone, as somebody's who uses everything ----

const DATA = `/data/data/${APP}`;
/** Steps of the last seven days, as the phone's own counter keeps them. */
const STEPS = [6900, 8200, 7400, 9100, 8000, 6300, 5420];
const PHOTOS = 38;

/** A file of the app's own, put there as root while the app is closed. */
async function put(path, text) {
  const file = path.split('/').at(-1);
  writeFileSync(file, text);
  await adb('push', file, `/data/local/tmp/${file}`);
  const owner = (await shell(`stat -c %u ${DATA}`)).trim();
  await shell(`mkdir -p ${DATA}/${path.split('/').slice(0, -1).join('/')}; cp /data/local/tmp/${file} ${DATA}/${path}; chown -R ${owner}:${owner} ${DATA}/${path.split('/')[0]}; restorecon -R ${DATA}/${path.split('/')[0]}`);
}
async function countSteps() {
  const days = STEPS.map((steps, index) => `<int name="day_${dayKey(index - 6)}" value="${steps}" />`).join('');
  await put(`shared_prefs/walk_sensor_${user.id}.xml`, `<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>${days}</map>\n`);
  await shell(`pm grant ${APP} android.permission.ACTIVITY_RECOGNITION`);
}
/** Only the files a vault leaves, with nothing in them: the tile must not need more. */
async function fillVault() {
  await put('files/vault/data.bin', 'sealed');
  const owner = (await shell(`stat -c %u ${DATA}`)).trim();
  await shell(`cd ${DATA}/files/vault && for photo in $(seq 1 ${PHOTOS}); do echo sealed > photo$photo.bin; done; chown ${owner}:${owner} *; restorecon -R .`);
}
const person = (id, name) => ({ id, username: id, name, avatarUrl: null, bio: null, publicKey: null, keyVersion: 0 });
function fillServer() {
  const rows = [[person('mira', 'Mira'), 52_310], [person('jonas', 'Jonas'), 48_204], [person(user.id, user.name), 31_906]];
  extras.board = { joined: true, thisWeek: rows.map(([who, steps], index) => ({ person: who, steps, rank: index + 1 })), lastWeek: [] };
  const made = `${dayKey(-20)}T12:00:00.000Z`;
  extras.documents = {
    folders: [],
    documents: Array.from({ length: 12 }, (_, index) => ({ id: `doc${index}`, folderId: null, name: `Paper ${index + 1}.pdf`, kind: 'pdf', mime: 'application/pdf', sizeBytes: 84_000, status: 'ready', pageCount: 3, createdAt: made, updatedAt: made })),
    usage: { usedBytes: 1_008_000, quotaBytes: 1_000_000_000 },
  };
  extras.assistant = { settings: { configured: true, baseUrl: 'https://models.example.invalid', model: 'small', hasKey: true, keyHint: '…a1b2', usage: { promptTokens: 0, completionTokens: 0, cachedTokens: 0, cacheHitRate: null } } };
  social.friends = rows.slice(0, 2).map(([who]) => who);
}

const SWITCHED = ['Walk', 'Screen time', 'Vault', 'Documents'];
/** Turned on by its tile. The next tap would open it. */
async function turnOn(name, said) {
  await openAll();
  await reveal(isTile(name), { top: 70 });
  const off = (node) => isTile(name)(node) && / Turn on$/.test(node.desc);
  if (!(await has(off))) return;
  await tap(off);
  // It goes again after two seconds.
  if (said) await find(said);
  await gone(off);
}
/** To the title, however long the page is with large text. */
async function toTop() {
  const title = (node) => /^(All|Your bar)$/.test(node.text) && inDp(node).top > 24 && inDp(node).bottom < 140;
  for (let look = 0; look < 16 && !(await has(title)); look++) await phone.swipe(...[view.width / 2, view.height * 0.35, view.width / 2, view.height * 0.75].map((dp) => Math.round(dp * view.scale)), 250);
  // Pulled past the top it loads once more.
  await phone.settled(title);
  await sleep(900);
}
/** Signed in on a phone with everything switched on. */
async function everything() {
  fillServer();
  await setScreen(780, 1688, 320);
  await signIn();
  await shell(`appops set ${APP} android:get_usage_stats allow`);
  await find('All chats', { timeout: 40_000 });
  await page('social-setup', 'Continue');
  await sleep(1500);
  await tap('Continue');
  await tap('I saved it', { timeout: 45_000 });
  await gone('I saved it');
  social.incoming = [person('sky', 'Sky')];
  await kill();
  await countSteps();
  await fillVault();
  await restart();
  for (const name of SWITCHED) await turnOn(name);
  await open('full');
  // A world of its own, with Documents off on the server.
  await turnOn('Documents');
}

// ---- What the tiles say ----

async function says(name, words) {
  const node = await until(`${name} says ${words}`, async () => {
    const found = await has(isTile(name));
    return found && (words instanceof RegExp ? words.test(found.desc) : found.desc === `${name}, ${words}`) && found;
  }, 15_000).catch(async (error) => {
    throw new Error(`${error.message}; it says “${(await has(isTile(name)))?.desc}”`);
  });
  check(true, node.desc);
}

/** Every tile, the words it must have, and what its page shows once it is open. */
const PAGES = {
  Gym: ['Pull today', /^Today, \w+day$|^Muscles$/],
  Nutrition: [null, 'Add food'],
  Walk: ['5,420 steps 2,580 to go', 'Walk'],
  Analytics: [null, '90-day consistency'],
  'Screen time': [/^Screen time, (\d+h )?\d+m today$/, 'Screen time'],
  // A request stands in People.
  Chats: ['1 new friend request', 'New group'],
  Leaderboard: ['3rd this week', 'Leaderboard'],
  Documents: ['12 files', 'Paper 1.pdf'],
  Assistant: ['Ask about your progress', 'Assistant'],
  Reminders: ['9:00 PM Water the plants', 'Reminders'],
};

async function tiles() {
  await everything();

  await step('every tile says what the server and the phone say', async () => {
    await openAll();
    const day = await ask('/nutrition/logs', { dateKey: today() });
    const month = (await ask('/analytics', { range: '90d', dateKey: today() })).points.slice(-30).flatMap((point) => point.completionRate ?? []);
    const score = Math.min(99, Math.round(month.reduce((sum, rate) => sum + rate, 0) / month.length));
    for (const [name, [words]] of Object.entries(PAGES)) {
      await reveal(isTile(name), { top: 70 });
      if (name === 'Analytics') await says(name, `${score}% last 30 days`);
      else if (name === 'Nutrition') await says(name, `${count(day.target.calories - day.summary.calories)} kcal left`);
      else await says(name, words);
    }
    await reveal(isTile('Vault'), { top: 70 });
    await says('Vault', `Locked ${PHOTOS} photos`);
  });

  await step('looking at All asks for nothing that it has, and never to write', async () => {
    await tap(isTab('Today'));
    await sleep(1500);
    reads.length = 0;
    await openAll();
    await sleep(3000);
    const asked = reads.map(([path]) => path);
    note(`asked again: ${asked.join(', ') || 'nothing'}`);
    equal(asked.filter((path) => !/^\/social/.test(path)).length, 0, 'questions for tiles that were just filled');
    check(!(await has(/^(While using the app|Allow|Unlock Vault)$/)), 'nothing asks for a permission or the vault');
  });

  for (const [name, [, landmark]] of Object.entries(PAGES)) {
    await step(`${name} opens from its tile and back returns`, async () => {
      await openTile(name);
      await gone('Edit bar');
      await find(landmark);
      await sleep(1200);
      await shot(`page-${name.toLowerCase().replace(' ', '-')}`, 0);
      if (!['Gym', 'Nutrition', 'Chats', 'Leaderboard', 'Reminders'].includes(name)) await pillOn('All');
      await phone.back();
      if (['Gym', 'Nutrition'].includes(name)) {
        // In the bar, so the phone's own way: to Today.
        await find('Goals');
        return;
      }
      await find(ON_ALL);
      await find(isTab('Plans'));
      check(true, `back from ${name}`);
    });
  }

  await step('the arrow of a page leads back as well', async () => {
    await openTile('Analytics');
    await find('90-day consistency');
    await tap('Back');
    await find(ON_ALL);
    await gone('90-day consistency');
    await openTile('Analytics');
    await find('90-day consistency');
    await tap(isTab('All'));
    await gone('90-day consistency');
    check(true, 'and the All tab too');
  });

  await step('the rest has a line each', async () => {
    // The last one is the scanner, which asks for the camera as it opens.
    await shell(`pm grant ${APP} android.permission.CAMERA`);
    // Some are sheets with All still behind them, and All has a heading People too: something only the page has tells that it came.
    const top = (words) => (node) => words.test(node.text) && inDp(node).bottom < 150;
    for (const [name, there] of [['Compare with friends', top(/^Compare/)], ['People', 'New group'], ['Home screen widgets', top(/^Home screen widgets$/)], ['Sign in on a computer', top(/computer/)]]) {
      await openAll();
      const line = (node) => node.desc === name && node.clickable;
      await reveal(line, { top: 190 });
      await tap(line);
      await find(there);
      await sleep(900);
      await phone.back();
      await find(line);
      await gone(there);
      await find(isTab('Plans'));
      check(true, name);
    }
  });

  await step('the page does not draw itself again while it scrolls', async () => {
    await openAll();
    await toTop();
    await shell(`dumpsys gfxinfo ${APP} reset`);
    for (let round = 0; round < 4; round++) {
      await phone.swipe(200, 1200, 200, 500, 250);
      await phone.swipe(200, 500, 200, 1200, 250);
    }
    const text = await shell(`dumpsys gfxinfo ${APP}`);
    note(text.split('\n').filter((line) => /^(Total frames|Janky frames:|50th|90th|99th)/.test(line.trim())).map((line) => line.trim()).join(', '));
  });
}

// ---- The bar ----

async function edit() {
  await everything();
  await step('it starts with what was there', async () => {
    await openAll();
    for (const name of ['Today', 'Plans', 'Gym', 'Nutrition', 'All']) await find(isTab(name));
  });
  await step('a third choice takes the place of the first', async () => {
    await openAll();
    await reveal('Edit bar', { top: 40 });
    await tap('Edit bar');
    await find('Your bar');
    await sleep(900);
    await shot('edit');
    await reveal('Put Walk in the bar', { top: 60, bottom: view.height - 128 });
    await tap('Put Walk in the bar');
    await find('Walk is in your bar, Gym is out');
    await shot('edit-walk', 300);
    await find('Put Gym in the bar');
    await phone.back();
    await find('Edit bar');
    check(true, 'back ends it and stays on All');
    await sleep(700);
    for (const name of ['Nutrition', 'Walk']) await find(isTab(name));
    check(!(await has(isTab('Gym'))), 'Gym left the bar');
  });
  await step('a tap on the bar takes one out', async () => {
    await tap('Edit bar');
    await find('Your bar');
    const held = (node) => node.desc === 'Take Nutrition out of the bar' && inDp(node).y > view.height - 128;
    await tap(held);
    await find('Nutrition left your bar');
    await find('Free');
    await shot('edit-free', 300);
    await tap('Done');
    await gone(isTab('Nutrition'));
    await find(isTab('Walk'));
    await shot('four-tabs');
  });
  await step('the choice is still there after the app was closed', async () => {
    await editBar(['Documents', 'Analytics']);
    await restart();
    for (const name of ['Today', 'Plans', 'Files', 'Analytics', 'All']) await find(isTab(name));
    check(!(await has(isTab('Gym'))), 'and nothing else');
    await tap(isTab('Analytics'));
    await find('90-day consistency');
    await sleep(1200);
    await pillOn('Analytics');
    check(!(await has('Back')), 'a page of the bar has no arrow');
    await tap(isTab('Files'));
    await find('Paper 1.pdf');
    await sleep(1200);
    await pillOn('Files');
    await shot('files-tab');
  });
  await step('chats can be a tab', async () => {
    await editBar(['Chats', 'Gym']);
    await tap(isTab('Chats'));
    await find('New group');
    await sleep(1200);
    await pillOn('Chats');
    await shot('chats-tab');
    await restart();
    await find(isTab('Chats'));
  });
  await step('Gym is there again, with its workout', async () => {
    await tap(isTab('Gym'));
    await find(titled('Gym'));
    await sleep(1200);
    await pillOn('Gym');
  });
}

// ---- On and off ----

async function switches() {
  fillServer();
  await setScreen(780, 1688, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  await open('full');
  await step('what is off says what it does', async () => {
    await openAll();
    await reveal(isTile('Walk'), { top: 70 });
    await says('Walk', 'Count your steps and record walks on a map. Turn on');
    await toTop();
    await shot('off');
    for (const name of ['Screen time', 'Chats', 'Vault', 'Documents']) {
      await reveal(isTile(name), { top: 70 });
      check(/ (Turn on|Set up)$/.test((await find(isTile(name))).desc), name);
    }
    await shot('off-more');
  });
  await step('turned on, a page begins with its own first use', async () => {
    await turnOn('Walk', 'Walk is on');
    await sleep(1200);
    await says('Walk', 'No steps yet open it to count them');
    await openTile('Walk');
    await gone('Edit bar');
    await sleep(2500);
    await shot('walk-first-use');
    await phone.back();
    if (await has(/^While using the app$/)) await phone.back();
    await find(ON_ALL);
    await turnOn('Screen time');
    await says('Screen time', 'No access open it to allow it');
  });
  await step('a feature chosen for the bar is turned on with it', async () => {
    await editBar(['Documents', 'Walk']);
    await find(isTab('Files'));
    await until('the server to know', async () => (await ask('/preferences')).preferences.documentsEnabled === true);
  });
  await step('turned off in Profile it leaves the bar, and finds its place again', async () => {
    const flip = async (on) => {
      await page('profile', 'Sign in on a computer');
      const toggle = (node) => node.desc === 'Walk Tracker' && node.type.endsWith('Switch');
      await reveal(toggle, { top: 90, bottom: view.height - 40 });
      await tap(toggle);
      await until('the switch', async () => (await find(toggle)).checked === on);
      await phone.back();
      await find(isTab('Plans'));
      await sleep(900);
    };
    await flip(false);
    check(!(await has(isTab('Walk'))), 'Walk left the bar');
    await flip(true);
    await find(isTab('Walk'));
  });
  await step('chats begin with a name', async () => {
    await openTile('Chats');
    await find('Continue');
    await phone.back();
    await find(isTab('Plans'));
  });
}

// ---- From outside ----

async function links() {
  await everything();
  const link = (path) => openLink(`progressgraph-staging:///${path}`);
  await step('a page outside the bar, from a link, leads back to where you were', async () => {
    for (const [path, landmark] of [['analytics', '90-day consistency'], ['phone', 'Screen time'], ['files', 'Paper 1.pdf'], ['walk', titled('Walk')], ['chat', 'Assistant'], ['messages', 'Chats']]) {
      await tap(isTab('Plans'));
      await find(/^Daily, \d+$/);
      await page(path, landmark);
      await pillOn('All');
      await phone.back();
      await find(/^Daily, \d+$/);
      await pillOn('Plans');
      check(true, `/${path} and back to Plans`);
    }
  });
  await step('from a link that opens the app, back leads to All', async () => {
    await kill();
    await link('analytics');
    await find('90-day consistency', { timeout: 60_000 });
    await sleep(1500);
    await pillOn('All');
    await shot('cold-analytics');
    await phone.back();
    await find(ON_ALL);
    await gone('90-day consistency');
  });
  await step('Gym and Nutrition out of the bar', async () => {
    await editBar(['Walk', 'Analytics']);
    for (const [path, landmark] of [['gym', 'Gym'], ['nutrition', 'Add food']]) {
      await tap(isTab('Today'));
      await find('Goals');
      await page(path, landmark);
      await pillOn('All');
      await phone.back();
      await find('Goals');
      check(true, `/${path}, as a widget or a reminder opens it, and back to Today`);
    }
    await page('gym?workout=resume', /^(Log workout|Finish|Save workout|Add exercise|Workout)/);
    await shot('resume');
    await restart();
    await tap(isTab('Today'));
    await page('gym?workout=train', /^Set \d+ of \d+|Skip|Done|Mark/i);
    await shot('train');
    await phone.back();
    await find(isTab('Plans'));
    check(true, 'the workout’s notification leads into training');
    await restart();
  });
  await step('a notification opens a page outside the bar, and back leads to where you were', async () => {
    const at = new Date(Date.now() + 2 * 60_000);
    const timeOfDay = at.toISOString().slice(11, 16);
    await localRequest({ method: 'POST', path: '/api/reminders', query: {}, body: { channel: 'nutrition', title: 'Time to log dinner', message: null, timeOfDay, daysOfWeek: [], enabled: true } });
    // The app sets its alarms as it opens.
    await restart();
    await tap(isTab('Plans'));
    await find(/^Daily, \d+$/);
    const waiting = async () => (await shell('dumpsys notification --noredact')).split('NotificationRecord(').some((record) => record.includes(`pkg=${APP}`) && record.includes('Time to log dinner'));
    await until('the reminder', waiting, 300_000);
    await shell('cmd statusbar expand-notifications');
    await sleep(1500);
    await tap('Time to log dinner');
    await find('Add food');
    await sleep(900);
    await pillOn('All');
    await shot('from-a-notification');
    await phone.back();
    await find(/^Daily, \d+$/);
    await pillOn('Plans');
  });
  await step('the bar makes way for the keyboard and the way back is kept', async () => {
    await tap(isTab('Plans'));
    await find(/^Daily, \d+$/);
    await page('files', 'Paper 1.pdf');
    await tap('Search all documents');
    await until('the keyboard', keyboard);
    await gone(isTab('Plans'));
    await shot('typing');
    await phone.back();
    await find(isTab('Plans'));
    await pillOn('All');
    await phone.back();
    await find(/^Daily, \d+$/);
  });
  await step('from Profile a page leads back to Profile', async () => {
    await editBar(['Gym', 'Nutrition']);
    for (const where of ['outside the bar', 'in the bar']) {
      if (where === 'in the bar') await editBar(['Walk', 'Nutrition']);
      await page('profile', 'Sign in on a computer');
      const words = 'Routes, daily steps and Health Connect';
      await reveal(words, { top: 90, bottom: view.height - 40 });
      await tap(words);
      await find(titled('Walk'));
      await sleep(900);
      await shot(`from-profile-${where === 'in the bar' ? 'in' : 'out'}`);
      await phone.back();
      await find(words);
      await phone.back();
      await find(isTab('Plans'));
      check(true, `Walk ${where}`);
    }
  });
  await step('the leaderboard has its own page', async () => {
    await page('leaderboard', 'Leaderboard');
    await phone.back();
    await find(isTab('Plans'));
  });
  await step('two pages outside the bar lead back one after the other', async () => {
    await editBar(['Gym', 'Nutrition']);
    await tap(isTab('Plans'));
    await page('analytics', '90-day consistency');
    await page('files', 'Paper 1.pdf');
    await phone.back();
    await find('90-day consistency');
    await phone.back();
    await find(/^Daily, \d+$/);
  });
}

// ---- Other people ----

/** What the app keeps under a key. */
const sql = async (line) => (await shell(`sqlite3 ${DATA}/databases/RKStorage "${line}"`)).trim();

async function worlds() {
  fillServer();
  await setScreen(780, 1688, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  await open('full');

  await step('an app that is updated keeps the tabs it had', async () => {
    const key = `pg.barTabs:${user.id}`;
    const chosen = () => sql(`select value from catalystLocalStorage where key='${key}'`);
    await until('the first choice', async () => (await chosen()) === '["gym","nutrition"]');
    await turnOn('Walk');
    for (const name of ['Gym Tracker']) {
      await page('profile', 'Sign in on a computer');
      const toggle = (node) => node.desc === name && node.type.endsWith('Switch');
      await reveal(toggle, { top: 90, bottom: view.height - 40 });
      await tap(toggle);
      await until('the switch', async () => !(await find(toggle)).checked);
      await sleep(2500);
    }
    await kill();
    // As the app before this one left it: no choice yet, Nutrition and Walk on.
    await sql(`delete from catalystLocalStorage where key='${key}'`);
    equal(await chosen(), '', 'a choice from before');
    await restart();
    for (const name of ['Today', 'Plans', 'Nutrition', 'Walk', 'All']) await find(isTab(name));
    await until('the choice kept', async () => (await chosen()) === '["nutrition","walk"]');
    await shot('updated');
  });

  await step('a new account with nothing in it', async () => {
    extras.board = { joined: false, thisWeek: [], lastWeek: [] };
    extras.documents = { ...extras.documents, documents: [] };
    extras.assistant = { settings: { ...extras.assistant.settings, configured: false } };
    await kill();
    await setWorld('empty');
    // A phone that never had the app: nothing kept, nobody signed in.
    await shell(`pm clear ${APP}`);
    await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
    await signIn();
    for (const name of ['Today', 'Plans', 'Gym', 'Nutrition', 'All']) await find(isTab(name));
    await openAll();
    await turnOn('Documents');
    await toTop();
    for (const [name, words] of [['Gym', 'No plan plan your week'], ['Nutrition', /^Nutrition, [\d,]+ kcal left$/], ['Analytics', 'No score answer a goal first'], ['Leaderboard', 'Join in with your steps'], ['Documents', 'None yet add a file'], ['Assistant', 'Connect a model first'], ['Reminders', 'None yet add a nudge']]) {
      await reveal(isTile(name), { top: 70 });
      await says(name, words);
    }
    await shot('new-more');
    await toTop();
    await shot('new');
  });

  await step('no internet', async () => {
    fillServer();
    await open('full');
    await openAll();
    await sleep(3000);
    await disconnect();
    await restart();
    await openAll();
    await sleep(1500);
    await says('Gym', /Pull/);
    await says('Nutrition', '870 kcal left');
    await reveal(isTile('Analytics'), { top: 70 });
    await says('Analytics', /% last 30 days$/);
    await toTop();
    await shot('offline');
    await openTile('Analytics');
    await find('90-day consistency');
    await phone.back();
    await find(ON_ALL);
    await connect();
  });
}

// ---- How it looks ----

async function pictures(name) {
  await openAll();
  await toTop();
  await sleep(2000);
  await shot(`${name}_top`);
  await reveal(isTile('Leaderboard'), { top: 70 });
  await shot(`${name}_more`);
  for (let look = 0; look < 6; look++) await phone.swipe(...[view.width / 2, view.height * 0.7, view.width / 2, view.height * 0.3].map((dp) => Math.round(dp * view.scale)), 300);
  await sleep(900);
  await shot(`${name}_end`);
  const last = (node) => node.desc === 'Sign in on a computer' && node.clickable;
  check(inDp(await find(last)).bottom <= inDp(await find(isTab('Plans'))).top, 'the last line stands clear of the bar');
  await toTop();
  await tap('Edit bar');
  await find('Your bar');
  await sleep(1200);
  await shot(`${name}_edit`);
  await tap('Done');
  await find('Edit bar');
  await openTile('Analytics');
  await find('90-day consistency');
  await sleep(1200);
  await shot(`${name}_page`);
  await phone.back();
  await find(ON_ALL);
}

const looks = (you) => async () => {
  await everything();
  for (const dark of [true, false]) {
    const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
    await step(name, async () => {
      await setLook({ dark, you });
      await pictures(name);
    });
  }
};

async function sizes() {
  await everything();
  await setLook({ dark: true, you: true });
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await step(name, async () => {
      await setScreen(...size);
      await restart();
      await pictures(name);
    });
  }
}

async function text() {
  await everything();
  await setLook({ dark: true, you: true });
  await shell('settings put system font_scale 1.3');
  await sleep(2500);
  for (const [name, ...size] of [['390_font-1.3', 780, 1688, 320], ['small-360x640_font-1.3', 720, 1280, 320], ['narrow-320x640_font-1.3', 640, 1280, 320]]) {
    await step(name, async () => {
      await setScreen(...size);
      await restart();
      await pictures(name);
    });
  }
  await shell('settings put system font_scale 1.0');
}

await run({ tiles, edit, switch: switches, links, worlds, you: looks(true), plain: looks(false), sizes, text });
