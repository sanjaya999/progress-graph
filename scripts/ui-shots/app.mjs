// Pictures of every screen of the app, and of the sheets, menus and dialogs opened from them, on an
// emulator against a server on the runner that holds only made-up data. PART picks the group:
// account | goals | health | tools | social | empty. Run by the website repo's ui-shots workflow,
// which starts that server. Files: $OUT/app/{light,dark,empty}/area__page__<screenful>.png
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import * as phone from '../android-e2e/phone.mjs';
import { WALK_IDS } from './walk-ids.mjs';

const { APP, OUT, adb, find, has, shell, sleep, swipe } = phone;
const PART = process.env.PART ?? 'account';
const seed = JSON.parse(readFileSync(process.env.SEED_OUT, 'utf8'));
const exec = promisify(execFile);
const taken = [];
const failed = [];
let width = 720;
let height = 1600;
let mode = 'light';

// ---- The phone ----

const png = async () => (await exec('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64 << 20, timeout: 30_000 })).stdout;

/** Android's own questions and complaints, which would cover the app. */
async function clear() {
  const nodes = await phone.nodes();
  const stalled = nodes.find(({ text }) => /isn't responding$|keeps stopping$/.test(text));
  if (stalled) console.log('system says', stalled.text);
  const button = nodes.find(({ text, pkg }) => (stalled && text === 'Close app')
    || (/permissioncontroller/.test(pkg) && /^(While using the app|Allow|Allow all)$/.test(text)));
  if (button) { await phone.tapAt(button.x, button.y); await sleep(1_000); }
}

/** Waits until two looks in a row are the same: nothing loading, nothing moving. A spinner never is. */
async function settle(tries = 6) {
  await sleep(500);
  let last = await png();
  for (let look = 0; look < tries; look++) {
    await sleep(500);
    const next = await png();
    if (next.equals(last)) return next;
    last = next;
  }
  return last;
}

function save(name, picture, folder = mode) {
  const path = `app/${folder}/${name}.png`;
  mkdirSync(join(OUT, 'app', folder), { recursive: true });
  writeFileSync(join(OUT, path), picture);
  taken.push({ path, surface: 'app', page: name.split('__').slice(0, 2).join('__') });
  console.log('shot', path);
}

/** What is written where: the same after a swipe means the page has ended. */
const layout = async () => (await phone.nodes()).filter((node) => node.pkg === APP && (node.text || node.desc))
  .map((node) => `${node.box} ${node.text} ${node.desc}`).join('|');

/** One picture for each screenful, until scrolling moves nothing. */
async function shoot(name, { long = true, folder, most = 6 } = {}) {
  await clear();
  let picture = await settle();
  if (!long) return save(`${name}__1`, picture, folder);
  for (let page = 1; page <= most; page++) {
    save(`${name}__${page}`, picture, folder);
    const before = await layout();
    await swipe(Math.round(width * 0.96), Math.round(height * 0.72), Math.round(width * 0.96), Math.round(height * 0.3), 900);
    picture = await settle(4);
    if (await layout() === before) return;
  }
}

const go = (path) => phone.openLink(`progressgraph-staging:///${path}`);
/** A new start, so no scroll position, sheet or back stack is left over. */
async function fresh(path = '') {
  await phone.kill();
  await phone.launch();
  await sleep(2_500);
  await clear();
  if (path) await go(path);
  await settle(8);
}

const tap = (query, options) => phone.tap(query, { timeout: 9_000, ...options });
/** Scrolls down until the thing is well on the screen, then presses it. */
async function reach(query, { press = true, last = false } = {}) {
  for (let look = 0; look < 12; look++) {
    const node = await has(query, look ? 300 : 3_000);
    if (node && node.y > height * 0.08 && node.y < height * 0.86) {
      if (press) await tap(query, { last });
      return node;
    }
    await swipe(Math.round(width * 0.96), Math.round(height * 0.7), Math.round(width * 0.96), Math.round(height * 0.4), 700);
    await sleep(500);
  }
  if (press) return tap(query, { last, timeout: 1_000 });
  throw new Error(`Not on this page: ${query}`);
}
const inputs = async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'));
async function write(index, text) {
  const box = (await inputs())[index];
  if (!box) throw new Error(`No field ${index}`);
  await phone.tapAt(box.x, box.y);
  await sleep(600);
  await phone.type(text);
}

async function step(name, task) {
  console.log(`-- ${name}`);
  try {
    await task();
  } catch (error) {
    failed.push({ name, reason: String(error.message).split('\n')[0].slice(0, 200) });
    console.log('FAILED', name, error.message.slice(0, 500));
    mkdirSync(join(OUT, 'failed'), { recursive: true });
    await png().then((picture) => writeFileSync(join(OUT, 'failed', `${name}.png`), picture)).catch(() => {});
    console.log(await phone.outline().catch(() => 'no outline'));
  }
}

const page = (name, path, options) => step(name, async () => { await fresh(path); await shoot(name, options); });
/** Opens a page, does the pressing, pictures what came up. */
const sheet = (name, path, open, options) => step(name, async () => { await fresh(path); await open(); await shoot(name, { most: 4, ...options }); });

const field = (index) => phone.focus(async () => (await inputs())[index]);

/** A busy emulator drops what is typed just after it starts, so this is tried a few times. */
async function signIn({ email, password }) {
  for (let attempt = 1; ; attempt++) {
    try {
      await phone.kill();
      await phone.launch();
      await find('Continue offline', { timeout: 120_000 });
      await settle(8);
      for (const [index, text] of [email, password].entries()) {
        await field(index);
        await sleep(800);
        await phone.type(text, { over: true });
      }
      await phone.key('KEYCODE_ENTER');
      await sleep(3_000);
      await clear();
      await find('Collections', { timeout: 60_000 });
      return;
    } catch (error) {
      console.log('sign-in attempt', attempt, error.message.split('\n')[0]);
      if (attempt === 4) throw error;
      await shell(`pm clear ${APP}`);
      await grant();
      await sleep(20_000);
    }
  }
}

/** Switches in Profile. Only two modules fit in the bar beside Overview, Plans and Analytics. */
async function modules(wanted) {
  await fresh('profile');
  const names = ['Gym Tracker', 'Nutrition Tracker', 'Walk Tracker', 'Screen Time', 'Vault', 'Documents', 'Assistant'];
  for (const name of names) {
    const toggle = (node) => node.type.endsWith('Switch') && node.desc === name;
    const node = await reach(toggle, { press: false });
    if (node.checked !== wanted.includes(name)) { await tap(toggle); await sleep(800); await clear(); }
  }
}

async function dark(on) {
  await fresh('profile');
  const toggle = (node) => node.type.endsWith('Switch') && node.desc === 'Dark mode';
  const node = await reach(toggle, { press: false });
  if (node.checked !== on) await tap(toggle);
  await sleep(1_500);
  mode = on ? 'dark' : 'light';
}

/** A tab of the bar, pressed there: some share their address with a page of the same name. */
async function tab(label) {
  await fresh('');
  await tap((node) => (node.text === label || node.desc === label || node.desc.startsWith(`${label},`)) && node.y > height * 0.86, { last: true });
}
const tabPage = (name, label, options) => step(name, async () => { await tab(label); await shoot(name, options); });

async function restoreChats() {
  await step('people__unlock', async () => {
    await fresh('social-setup');
    await shoot('people__unlock', { long: false });
    await tap('Enter recovery code');
    await shoot('people__enter-code', { long: false });
    const box = (await inputs())[0];
    await phone.tapAt(box.x, box.y);
    await sleep(1_000);
    // The field redraws itself as it is typed into and loses keys that come all at once.
    for (const four of seed.me.recovery.match(/.{1,4}/g)) { await shell(`input text ${four}`); await sleep(900); }
    await find(/^28 of 28/);
    if (!(await has('Unlock'))) await phone.back();
    await tap('Unlock');
    await phone.gone('Unlock', 45_000);
  });
}

// ---- The groups ----

const groups = {
  async account() {
    await step('account__login', async () => {
      await phone.launch();
      await find('Continue offline', { timeout: 90_000 });
      await shoot('account__login');
      await shoot('account__login', { long: false, folder: 'light' });
      await tap('Continue offline');
      await find('Use offline');
      await shoot('account__login__offline-sheet', { long: false });
      await phone.back();
      await tap(/Create an account/, { last: true });
      await shoot('account__register');
    });
    // Where sign-in returns to: it only waits there.
    await step('account__auth-callback', async () => { await fresh('auth/callback'); save('account__auth-callback__1', await png()); });
    await step('account__sign-in', async () => { await signIn(seed.me); });
    await restoreChats();
    await page('account__profile', 'profile');
    await page('account__widgets', 'widgets');
    await page('account__signin-computer', 'signin');
    await page('account__open', 'open', { long: false });
    await page('account__not-found', 'nothing-here', { long: false });
    await page('reminders__list', 'reminders');
    await sheet('reminders__new', 'reminders', () => tap('New', { last: true }));
    await sheet('reminders__edit', 'reminders', () => reach('Edit Drink water'));
    await sheet('reminders__time-picker', 'reminders', async () => { await tap('New', { last: true }); await reach(/^\d{1,2}:\d{2}( [AP]M)?$/); }, { long: false });
    await sheet('reminders__delete', 'reminders', async () => { await reach('Edit Drink water'); await reach('Delete reminder'); }, { long: false });
    await sheet('account__profile__server-url', 'profile', () => reach('Server URL'));
    await sheet('account__profile__sign-out', 'profile', () => reach('Sign Out'), { long: false });
    await step('account__theme-colour', async () => {
      await fresh('profile');
      await reach((node) => node.desc === 'Material You' && node.type.endsWith('Switch'), { press: false });
      await shoot('account__theme-colour', { long: false });
    });
    await step('account__tab-bar', async () => {
      await modules(['Walk Tracker', 'Screen Time']);
      await fresh('');
      await shoot('account__tab-bar-other-modules', { long: false });
      await modules(['Gym Tracker', 'Nutrition Tracker']);
    });
    await step('account__dark', async () => {
      await dark(true);
      await page('account__profile', 'profile');
      await shell(`pm clear ${APP}`);
      await grant();
      // Signed out, the app follows what it last knew: the phone's own setting.
      await shell('cmd uimode night yes');
      await phone.launch();
      await find('Continue offline', { timeout: 90_000 });
      await shoot('account__login');
      await shell('cmd uimode night no');
    });
  },

  async goals() {
    await signIn(seed.me);
    await restoreChats();
    const looks = async () => {
      await tabPage('goals__overview', 'Overview');
      await tabPage('goals__plans', 'Plans');
      await tabPage('analytics__home', 'Analytics');
    };
    await looks();
    for (const tabName of ['Weekly', 'Monthly', 'Once']) {
      await step(`goals__plans__${tabName}`, async () => { await tab('Plans'); await tap(new RegExp(`^${tabName}`)); await shoot(`goals__plans__${tabName.toLowerCase()}`); });
    }
    await page('goals__collection', `collection/${seed.me.collectionId}`);
    await sheet('goals__collection__edit', `collection/${seed.me.collectionId}`, () => tap('Edit collection'));
    await sheet('goals__collection__delete', `collection/${seed.me.collectionId}`, () => reach('Delete collection'), { long: false });
    await sheet('goals__collection__new', 'plans', () => reach(/^\+ New|New collection/));
    await sheet('goals__goal-new', 'plans', () => tap('New goal'));
    await sheet('goals__goal-edit', 'plans', () => reach('Edit Read 20 pages'));
    await sheet('goals__goal-reminder-time', 'plans', async () => { await tap('New goal'); await reach('Remind me about this goal'); });
    await sheet('goals__goal-delete', 'plans', async () => { await reach('Edit Read 20 pages'); await reach('Delete'); }, { long: false });
    const once = async () => { await tap(/^Once/); };
    await sheet('goals__task-new', 'plans', async () => { await once(); await tap('New task'); });
    await sheet('goals__task-edit', 'plans', async () => { await once(); await reach(/^Edit Water the plants/); });
    await sheet('goals__date-picker', 'plans', async () => { await once(); await tap('New task'); await tap('Pick date'); }, { long: false });
    await sheet('goals__time-picker', 'plans', async () => {
      await once(); await tap('New task'); await tap((node) => node.desc === 'Remind me' && node.type.endsWith('Switch'));
      await reach(/^\d{1,2}:\d{2}( [AP]M)?$/);
    }, { long: false });
    await sheet('goals__task-delete', 'plans', async () => { await once(); await reach(/^Edit Water the plants/); await reach('Delete'); }, { long: false });
    await sheet('analytics__date-picker', '', async () => { await tap('Analytics', { last: true }); await tap(/^Calendar$|\d{4}$/); }, { long: false });
    await dark(true);
    await looks();
  },

  async health() {
    await signIn(seed.me);
    await modules(['Gym Tracker', 'Nutrition Tracker']);
    await tabPage('gym__home', 'Gym');
    await tabPage('nutrition__home', 'Nutrition');
    const onTab = (name, label, open, options) => step(name, async () => { await tab(label); await open(); await shoot(name, { most: 4, ...options }); });
    await onTab('gym__log-workout', 'Gym', () => reach(/^Log Workout$|^Log your first$/));
    await onTab('gym__log-workout__exercises', 'Gym', async () => { await reach(/^Log Workout$/); await reach('Add machine or exercise'); });
    await onTab('gym__log-workout__custom-machine', 'Gym', async () => {
      await reach(/^Log Workout$/); await reach('Add machine or exercise'); await reach('Create Custom Machine');
    });
    await onTab('gym__log-workout__sets', 'Gym', async () => {
      await reach(/^Log Workout$/); await reach('Add machine or exercise'); await reach(/Barbell Bench Press/);
      await phone.back();
    });
    await onTab('gym__rest-timer', 'Gym', async () => {
      await reach((node) => /complete$/.test(node.desc), { press: false }).catch(async () => { await reach(/^Log Workout$/); });
      const inputsNow = await inputs();
      if (inputsNow.length > 2) { await write(1, '60'); await phone.back(); await write(2, '8'); await phone.back(); }
      await reach((node) => /complete$/.test(node.desc));
    }, { long: false });
    await onTab('gym__workout', 'Gym', () => reach(/^(Push|Pull|Legs), /));
    await onTab('gym__workout__delete', 'Gym', async () => { await reach(/^(Push|Pull|Legs), /); await reach('Delete workout'); }, { long: false });
    await onTab('gym__schedule', 'Gym', () => reach('Schedule'));
    await onTab('gym__split-exercises', 'Gym', () => reach(/^(Push|Pull|Legs) exercises:/));
    await onTab('nutrition__log-food', 'Nutrition', () => reach('Log food'));
    await onTab('nutrition__new-food', 'Nutrition', async () => { await reach('Log food'); await reach('New food'); });
    await onTab('nutrition__saved-meals', 'Nutrition', () => reach('Saved Meals'));
    await onTab('nutrition__new-meal', 'Nutrition', async () => { await reach('Saved Meals'); await reach('Create a meal'); });
    await onTab('nutrition__targets', 'Nutrition', () => reach('Edit targets'));
    await onTab('nutrition__water', 'Nutrition', () => reach('Custom'));
    await onTab('nutrition__weight-target', 'Nutrition', () => reach(/^Target: |Set (a )?target|^Weight target/));
    await onTab('nutrition__date-picker', 'Nutrition', () => tap(/^Today · /), { long: false });
    await onTab('nutrition__delete-entry', 'Nutrition', () => reach(/^Delete /), { long: false });

    await modules(['Walk Tracker', 'Screen Time']);
    await step('walk__list', async () => { await tab('Walk'); await sleep(8_000); await shoot('walk__list'); });
    await page('walk__list-screen', 'walk');
    await sheet('walk__step-target', 'walk', () => reach(/^Daily step target/));
    await step('walk__detail', async () => { await fresh(`walk/${WALK_IDS[0]}`); await sleep(6_000); await shoot('walk__detail'); });
    await sheet('walk__detail__share', `walk/${WALK_IDS[0]}`, async () => { await tap('Share walk'); await sleep(5_000); });
    await sheet('walk__detail__rename', `walk/${WALK_IDS[0]}`, () => reach('Rename walk'));
    await sheet('walk__detail__delete', `walk/${WALK_IDS[0]}`, () => tap('Delete walk'), { long: false });
    await step('walk__record', async () => {
      await adb('emu', 'geo', 'fix', '-30.02', '0.02', '12');
      await fresh('walk/record');
      for (let i = 1; i <= 25; i++) { await adb('emu', 'geo', 'fix', String(-30.02 + i * 0.0002), String(0.02 + i * 0.00012), '12'); await sleep(1_500); }
      await clear();
      save('walk__record__1', await png());
      if (await has('Pause')) { await tap('Pause'); await shoot('walk__record__paused', { long: false }); }
      await tap('Discard walk');
      await shoot('walk__record__discard', { long: false });
    });
    await dark(true);
    await step('walk__detail', async () => { await fresh(`walk/${WALK_IDS[0]}`); await sleep(6_000); await shoot('walk__detail'); });
    await modules(['Gym Tracker', 'Nutrition Tracker']);
    await tabPage('gym__home', 'Gym');
    await tabPage('nutrition__home', 'Nutrition');
  },

  async tools() {
    await signIn(seed.me);
    await page('assistant__chat', 'assistant');
    await page('assistant__history', 'assistant/history');
    await step('assistant__conversation', async () => { await fresh('assistant/history'); await tap(/How did my week go/); await shoot('assistant__conversation'); });
    await sheet('assistant__attach', 'assistant', () => tap('Add a photo'), { long: false });
    await sheet('assistant__delete-chat', 'assistant/history', () => tap(/^Delete/), { long: false });
    await page('assistant__settings', 'assistant-settings');
    await modules(['Vault', 'Documents']);
    await tabPage('docs__home', 'Documents');
    await page('docs__home-screen', 'documents');
    await page('docs__view', `documents/${seed.me.documentId}`);
    await sheet('docs__actions', 'documents', () => reach(/Study plan/).then(async () => { await phone.back(); await phone.hold(/Study plan/); }));
    await sheet('docs__new-folder', 'documents', () => tap('New folder'));
    await sheet('docs__upload', 'documents', () => tap('Upload a file'), { long: false });

    await tabPage('vault__locked-or-empty', 'Vault');
    await step('vault__empty-screen', async () => { await fresh('vault'); await shoot('vault__empty-screen'); });
    await sheet('vault__add', 'vault', () => tap('Add', { last: true }));
    await step('vault__entry-form', async () => {
      await fresh('vault');
      await tap('Add', { last: true });
      for (const [index, title] of ['Passport', 'Health insurance', 'Library card'].entries()) {
        if (index) { await fresh('vault'); await tap('Add', { last: true }); }
        const kinds = (await phone.nodes()).filter((node) => node.clickable && node.y > height * 0.3 && node.desc);
        if (!kinds[index]) throw new Error('No kind of entry to choose');
        await phone.tapAt(kinds[index].x, kinds[index].y);
        await settle(5);
        if (!index) await shoot('vault__entry-form');
        await fresh('vault');
        await tap('Add', { last: true });
        await phone.tapAt(kinds[index].x, kinds[index].y);
        await settle(5);
        await write(0, title);
        await phone.back();
        await write(1, `MADE-UP-${1000 + index}`).catch(() => {});
        await phone.back();
        await reach('Save');
        await settle(5);
      }
    });
    await page('vault__list', 'vault');
    await sheet('vault__entry', 'vault', () => reach(/Passport/));
    await sheet('vault__entry__edit', 'vault', async () => { await reach(/Passport/); await reach('Edit'); });
    await sheet('vault__how-it-works', 'vault', () => reach('How Vault keeps things safe'));
    await page('vault__photo', 'vault-photo');
    await page('screen-time__screen', 'screen-time');
    await modules(['Screen Time', 'Vault']);
    await tabPage('screen-time__tab', 'Screen time');
    await step('screen-time__bedtime', async () => { await tab('Screen time'); await reach('Bedtime'); await shoot('screen-time__bedtime', { most: 3 }); });
    await step('screen-time__paused-apps', async () => { await tab('Screen time'); await reach(/Paused apps|^Choose|^Focus/); await shoot('screen-time__paused-apps', { most: 3 }); });
  },

  async social() {
    await signIn(seed.me);
    await restoreChats();
    const chat = `chat/${seed.me.chatId}`;
    const group = `chat/${seed.me.groupId}`;
    const jordan = seed.friends[0];
    const looks = async () => {
      await page('chat__list', 'chats');
      await step('chat__private', async () => { await fresh(chat); await sleep(4_000); await shoot('chat__private', { long: false }); });
      await step('chat__group', async () => { await fresh(group); await sleep(4_000); await shoot('chat__group', { long: false }); });
    };
    await modules(['Assistant']);
    await tabPage('chat__tab', 'Chat');
    await looks();
    await step('chat__private__older', async () => {
      await fresh(chat);
      await sleep(4_000);
      for (let i = 2; i <= 4; i++) {
        await swipe(Math.round(width / 2), Math.round(height * 0.3), Math.round(width / 2), Math.round(height * 0.75), 800);
        save(`chat__private__${i}`, await settle(6));
      }
    });
    await page('chat__info', `${chat}/info`);
    await page('chat__group-info', `${group}/info`);
    await sheet('chat__new', 'chat/new', async () => {});
    await sheet('chat__message-menu', chat, async () => { await sleep(3_000); await phone.hold(/^You, See you there/); }, { long: false });
    await sheet('chat__reaction-picker', chat, async () => { await sleep(3_000); await phone.hold(/^You, See you there/); await tap(/More reactions|All emoji|^\+$/); }, { long: false });
    await sheet('chat__delete-question', chat, async () => { await sleep(3_000); await phone.hold(/^You, See you there/); await tap('Delete'); }, { long: false });
    await sheet('chat__emoji-panel', chat, () => tap('Emoji'), { long: false });
    await sheet('chat__gif-panel', chat, async () => { await tap('Emoji'); await tap('GIFs'); await sleep(4_000); }, { long: false });
    await sheet('chat__attach-photos', chat, async () => { await tap('Add photos'); await sleep(2_000); await clear(); }, { long: false });
    await sheet('chat__camera', chat, async () => { await tap('Take a photo'); await sleep(4_000); await clear(); }, { long: false });
    await sheet('chat__recording', chat, async () => { await tap('Record a voice note'); await sleep(2_000); await clear(); }, { long: false });
    await sheet('chat__photo-viewer', chat, async () => { await sleep(3_000); await reachUp(/^Photo 1/); }, { long: false });
    await page('people__list', 'people');
    await page('people__me', 'people/me');
    await sheet('people__me__new-code', 'people/me', () => reach('New recovery code'), { long: false });
    await page('people__person', `people/${jordan.id}`);
    await page('people__request', `people/${seed.friends[2].id}`);
    await sheet('people__security-code', `people/${jordan.id}`, () => reach('Security code'));
    await sheet('people__report', `people/${jordan.id}`, () => reach('Report'));
    await sheet('people__remove', `people/${jordan.id}`, () => reach('Remove friend'), { long: false });
    await sheet('people__block', `people/${jordan.id}`, () => reach('Block'), { long: false });
    await page('people__compare', 'compare');
    await sheet('account__open-invite', `open?add=${seed.friends[0].username}`, () => sleep(3_000), { long: false });
    await step('call__outgoing', async () => {
      await fresh(chat);
      await tap('Voice call');
      await sleep(5_000);
      await clear();
      save('call__outgoing__1', await png());
      await tap('End call');
    });
    await step('call__video', async () => {
      await fresh(chat);
      await tap('Video call');
      await sleep(6_000);
      await clear();
      save('call__video__1', await png());
      await tap('End call');
    });
    await dark(true);
    await looks();
  },

  async empty() {
    await signIn(seed.empty);
    const tabs = [['goals__overview', 'Overview'], ['goals__plans', 'Plans'], ['analytics__home', 'Analytics']];
    const look = async ([name, label]) => step(name, async () => { await tab(label); await shoot(name, { folder: 'empty', most: 3 }); });
    for (const item of tabs) await look(item);
    await modules(['Gym Tracker', 'Nutrition Tracker']);
    for (const item of [['gym__home', 'Gym'], ['nutrition__home', 'Nutrition']]) await look(item);
    await modules(['Walk Tracker', 'Screen Time']);
    for (const item of [['walk__list', 'Walk'], ['screen-time__tab', 'Screen time']]) await look(item);
    await modules(['Vault', 'Documents']);
    for (const item of [['vault__list', 'Vault'], ['docs__home', 'Documents']]) await look(item);
    await modules(['Assistant']);
    await look(['chat__tab', 'Chat']);
    for (const [name, path] of [['assistant__chat', 'assistant'], ['reminders__list', 'reminders'], ['people__setup', 'social-setup']]) {
      await step(name, async () => { await fresh(path); await shoot(name, { folder: 'empty', most: 2 }); });
    }
  },
};

/** Up the chat until the thing shows, then presses it. */
async function reachUp(query) {
  for (let look = 0; look < 8 && !(await has(query, 800)); look++) {
    await swipe(Math.round(width / 2), Math.round(height * 0.35), Math.round(width / 2), Math.round(height * 0.7), 700);
  }
  await tap(query);
}

async function grant() {
  for (const permission of ['POST_NOTIFICATIONS', 'CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'ACTIVITY_RECOGNITION', 'READ_MEDIA_IMAGES']) {
    await shell(`pm grant ${APP} android.permission.${permission} || true`);
  }
  await shell(`appops set ${APP} GET_USAGE_STATS allow || true`);
  await shell(`dumpsys deviceidle whitelist +${APP}`);
}

try {
  // The system is still busy just after the reboot.
  await sleep(60_000);
  // The system's own apps stall on a new emulator; their complaints would cover ours.
  await shell('settings put global hide_error_dialogs 1');
  await shell('wm size 720x1600; wm density 280');
  await shell('settings put secure autofill_service null; cmd uimode night no; settings put global heads_up_notifications_enabled 0; settings put system screen_off_timeout 1800000; svc power stayon true');
  await shell('for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done');
  // The same clock and a quiet status bar in every picture.
  await shell('settings put global sysui_demo_allowed 1');
  for (const command of ['enter', 'clock -e hhmm 0941', 'battery -e level 100 -e plugged false', 'network -e wifi show -e level 4 -e mobile hide', 'notifications -e visible false']) {
    await shell(`am broadcast -a com.android.systemui.demo -e command ${command} || true`).catch((error) => console.log('demo mode', error.message.slice(0, 200)));
  }
  await phone.startDriver();
  phone.installApp(process.env.APK);
  await grant();
  await groups[PART]();
} catch (error) {
  failed.push({ name: `${PART} stopped`, reason: String(error.message).slice(0, 300) });
  console.log(error.stack);
  console.log(await phone.outline().catch(() => ''));
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `app-${PART}.json`), JSON.stringify({ part: `app ${PART}`, taken, failed, notes: seed.notes }, null, 1));
  console.log(`app ${PART}: ${taken.length} pictures, ${failed.length} steps failed`, failed);
}
