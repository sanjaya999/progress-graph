// One-day goals on the emulator: against a local server with the connection cut in between
// (PART=account), and in offline mode across midnight (PART=offline).
// Each part has its own emulator. Pictures land in $OUT.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import * as phone from './phone.mjs';

const { APP, adb, find, gone, has, launch, kill, openLink, shell, shot, sleep, swipe, tap } = phone;

const DAY = 86_400;
const user = { id: 'river', name: 'River', email: 'river@example.invalid', createdAt: new Date().toISOString() };
const token = randomBytes(32).toString('hex');
let goals = [];
let checkIns = [];
const writes = [];

const server = createServer({ key: readFileSync('local.key'), cert: readFileSync('local.crt') }, async (req, res) => {
  const path = req.url.split('?')[0].slice(4);
  console.log('  >', req.method, path);
  res.on('close', () => console.log('  <', req.method, path, res.writableFinished ? res.statusCode : 'cut off'));
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const reply = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (path === '/auth/login') return reply({ token, user });
  if (path === '/auth/me') return reply({ user });
  if (path === '/auth/providers') return reply({ googleEnabled: false });
  if (path === '/goals' && req.method === 'GET') return reply({ goals, checkIns });
  if (path === '/goals') {
    writes.push(['goal', input]);
    const at = `${input.onDate}T12:00:00.000Z`;
    const goal = { id: '11111111-1111-4111-8111-111111111111', sortOrder: 0, description: null, collectionId: null, createdAt: at, archivedAt: at, ...input };
    goals = [...goals, goal];
    return reply({ goal }, 201);
  }
  if (path === '/checkins' && req.method === 'GET') return reply({ checkIns });
  if (path === '/checkins') {
    writes.push(['check-in', input]);
    const checkIn = { id: '22222222-2222-4222-8222-222222222222', note: null, ...input };
    checkIns = [checkIn];
    return reply({ checkIn });
  }
  if (path === '/reminders') return reply({ reminders: [] });
  if (path === '/collections') return reply({ collections: [] });
  return reply({ error: 'Unavailable' }, 404);
});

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
const go = (path) => openLink(`progressgraph-staging:///${path}`);
const field = (index) => phone.focus(async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'))[index]);
const track = (title) => `Status for ${title}`;
const edit = (title) => `Edit ${title}`;
const remindMe = (node) => node.desc === 'Remind me about this goal' && node.type.endsWith('Switch');
/** A goal's row on Today, which ends with its answer. Its answers open under it. */
const row = (title) => (node) => node.desc === title || node.desc.startsWith(`${title}, `);
/** The button that opens a one-day goal's answers in Plans. */
const answerOf = (title) => (node) => node.desc === `Answer ${title}` || node.desc.startsWith(`Answer ${title}, `);
async function openGoal(title) {
  await phone.settled(row(title));
  if (!(await has(track(title)))) await tap(row(title));
  await phone.settled(track(title));
}
/** One of Done, Semi and Miss of the open goal; `on` asks for it selected. */
async function choice(title, word, on, timeout = 15_000) {
  const label = on ? `${word}, tap to clear` : word;
  for (const until = Date.now() + timeout; ;) {
    const screen = await phone.nodes();
    const open = screen.find((node) => node.desc === track(title));
    const found = open && screen.find((node) => node.desc === label && node.y >= open.box[1] && node.y <= open.box[3]);
    if (found) return found;
    if (Date.now() > until) throw new Error(`${title} does not show “${label}”`);
    await sleep(300);
  }
}
async function mark(title, word) {
  await openGoal(title);
  const { x, y } = await choice(title, word, false);
  await phone.tapAt(x, y);
  // An answered goal closes and the next one opens.
  await find(`${title}, ${word}`);
}
/** The index on the ribbon. */
async function index() {
  const numbers = (await phone.nodes()).filter((node) => /^[\d,]+$/.test(node.text) && node.y < 350);
  const big = numbers.sort((a, b) => b.box[3] - b.box[1] - (a.box[3] - a.box[1]))[0];
  return Number(big?.text.replaceAll(',', ''));
}
/** Scrolls the open form until it stands clear of the title and the save button. */
async function inForm(query) {
  for (let look = 0; look < 16; look++) {
    const node = await has(query, look ? 0 : 1500);
    if (node && node.y > 330 && node.y < 1405) return node;
    const up = look > 8;
    await swipe(360, up ? 600 : 1100, 360, up ? 1100 : 600, 700);
    await sleep(600);
  }
  throw new Error(`Not in this form: ${query}`);
}
async function name(title) {
  await field(0);
  await phone.type(title);
  await phone.back();
  await sleep(500);
}
const seconds = async () => Number((await shell('date +%s')).trim());
const dayOf = async (offset) => (await shell(`date -d @${(await seconds()) + offset * DAY} +%F`)).trim();
/** Local time `clock` on the day `offset` days from now. */
async function setClock(offset, clock) {
  const [month, day] = (await dayOf(offset)).slice(5).split('-');
  const year = (await dayOf(offset)).slice(0, 4);
  const [hour, minute, second] = clock.split(':');
  await shell(`settings put global auto_time 0; date ${month}${day}${hour}${minute}${year}.${second}`);
}
/** Scrolls until it is clear of the header and the tab bar: down to the end, then back up, as lists load late. */
async function reveal(query) {
  await find('Today');
  for (let look = 0; look < 24; look++) {
    const node = await has(query, look ? 0 : 3000);
    if (node && node.y > 260 && node.y < 1300) return node;
    const up = look > 7 && look < 18;
    await swipe(360, up ? 600 : 1150, 360, up ? 1150 : 600, 800);
    await sleep(700);
  }
  throw new Error(`Not on this page: ${query}`);
}
async function page(path, landmark) {
  // A link that comes while the screen is rebuilt, for dark mode or larger text, is lost.
  for (let attempt = 0; attempt < 3; attempt++) {
    await go(path);
    if (await has(landmark, 10_000)) break;
    console.log(`The link to /${path} was lost; once more`);
  }
  await find(landmark);
  await sleep(700);
}
const today = () => page('', /^All time$|^Open the graph/);
const plans = () => page('plans', /^Daily, \d+$/);
async function once() {
  await plans();
  await tap(/^Once, \d+$/);
  // The pages slide.
  await sleep(1200);
}
async function save(label) {
  await tap(label);
  await gone((node) => node.desc === label || node.desc === 'busy' || node.text === 'New goal' && node.y < 330 || node.text === 'Edit goal', 15_000);
  await sleep(700);
}

try {
  server.listen(9443, '127.0.0.1');
  await shell('wm size 720x1600; wm density 280; settings put secure autofill_service null; cmd uimode night no');
  await phone.startDriver();
  phone.installApp(process.env.APK);
  await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);

  await (process.env.PART.startsWith('account') ? account() : offline());
} catch (error) {
  await shot('failure').catch(() => {});
  console.log(await phone.outline().catch(() => ''));
  // Made up in this run: what the phone holds of the goals and of unsent changes.
  console.log(await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select key, substr(value, 1, 700) from catalystLocalStorage where key like '%:plans' or key like '%utbox%'"`).catch(() => ''));
  throw error;
} finally {
  server.close();
  server.closeAllConnections();
}

async function account() {
  await launch();
  await find('Continue offline', { timeout: 60_000 });
  await field(0);
  await phone.type(user.email);
  await field(1);
  await phone.type(randomBytes(12).toString('hex')).catch(() => { throw new Error('Could not fill password'); });
  await phone.key('KEYCODE_ENTER');
  await find('Today', { timeout: 45_000 });

  await once();
  await tap('New goal');
  await name('Water the plants');
  await inForm('Day');
  await tap('Today');
  await inForm('Priority');
  await tap('High');
  await save('Add goal');
  await find(answerOf('Water the plants'));
  const today_ = await dayOf(0);
  const sent = writes.find(([kind]) => kind === 'goal')?.[1];
  check(sent?.cadence === 'daily' && sent.onDate === today_ && sent.weight > 5, 'the goal is sent as a daily one with its day and priority');

  // A Done made offline survives a restart and reaches the server once.
  await today();
  await reveal(row('Water the plants'));
  await disconnect();
  await mark('Water the plants', 'Done');
  await shot('offline-done');
  check(!writes.some(([kind]) => kind === 'check-in'), 'nothing reached the server while offline');
  await kill();
  await launch();
  await reveal('Water the plants, Done');
  check(true, 'the offline Done is still there after a restart');
  await connect();
  await shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  await launch();
  const arrived = () => writes.filter(([kind]) => kind === 'check-in');
  for (let look = 0; look < 60 && arrived().length === 0; look++) await sleep(1000);
  check(arrived().length === 1 && arrived()[0][1].status === 'done' && arrived()[0][1].periodKey === today_, 'the Done reached the server once, for its day');
}

/** Everything on the phone, no server. */
async function offline() {
  const gift = 'Buy a birthday gift for the whole family';
  await disconnect();
  // Morning, so a reminder is still ahead.
  await setClock(0, '08:00:00');
  await launch();
  await tap('Continue offline', { timeout: 60_000 });
  await find('Use offline');
  await tap('Continue offline', { last: true });
  await phone.pastWelcome();
  await find('Today', { timeout: 45_000 });

  await plans();
  await find('No daily goals yet');
  await tap(/^Weekly, 0$/);
  await find('No weekly goals yet');
  await tap(/^Monthly, 0$/);
  await find('No monthly goals yet');
  await tap(/^Once, 0$/);
  await find('No one-day goals yet');
  await shot('once-empty');

  // For tomorrow, High, with a reminder.
  await tap('New goal');
  await name('Call the bank');
  await find('One day only');
  await shot('goal-form-once');
  for (const label of ['Day', 'Category', 'Description (optional)', 'Priority']) await inForm(label);
  check(!(await has(/task/i)), 'the form speaks of goals only');
  await tap('High');
  await inForm(remindMe);
  const { y: remindY } = await tap(remindMe);
  await sleep(700);
  // From the row itself: on the time wheel a swipe turns the wheel.
  await swipe(150, remindY, 150, 420, 700);
  await inForm('9:00 AM');
  await tap('9:00 AM');
  await sleep(700);
  await shot('goal-form-reminder');
  await save('Add goal');
  await find('Tomorrow');
  await find('9:00 AM');
  await shot('once-tomorrow');

  // The form keeps what was typed when the repeat changes to Once.
  await tap(/^Daily, \d+$/);
  await tap('New goal');
  await name('Renew passport');
  await shot('goal-form-daily');
  await tap('Once');
  await find('Pick date');
  check(await has((node) => node.type.endsWith('EditText') && node.text === 'Renew passport'), 'Once keeps the title');
  await inForm('Pick date');
  await tap('Pick date');
  await sleep(1000);
  await shot('pick-date');
  await phone.back();
  await sleep(700);
  await save('Add goal');

  await tap(/^Once, \d+$/);
  await sleep(1200);
  await tap('New goal');
  await name(gift);
  await inForm('Today');
  await tap('Today');
  await save('Add goal');

  await today();
  await reveal(row(gift));
  check(!(await has('Tasks')), 'Today has no Tasks group');
  check(!(await has(row('Call the bank'))), 'a goal for tomorrow is not on Today');
  const before = await index();
  await mark(gift, 'Miss');
  await sleep(1000);
  check((await index()) < before, 'it counts toward the day');
  await openGoal(gift);
  const again = await choice(gift, 'Semi', false);
  await phone.tapAt(again.x, again.y);
  await find(`${gift}, Semi`);
  await sleep(1000);
  check((await index()) === before, 'Semi leaves the index where it was');
  await shot('today-semi');
  // Tapped again it is open; it will be missed.
  await openGoal(gift);
  const { x, y } = await choice(gift, 'Semi', true);
  await phone.tapAt(x, y);
  await choice(gift, 'Semi', false);

  // The reminder set yesterday fires with the app in the background. A force-stop would cancel it.
  // Android sets it in its own time after a restart.
  const alarms = () => shell('dumpsys alarm | grep -c expo.modules.notifications || true').then(Number);
  for (let look = 0; look < 60 && !(await alarms()); look++) await sleep(2000);
  await phone.key('KEYCODE_HOME');
  await sleep(1500);
  await setClock(1, '08:59:30');
  let rang = false;
  for (let look = 0; look < 70 && !rang; look++) {
    await sleep(3000);
    rang = (await shell('dumpsys notification --noredact')).split('NotificationRecord(').some((record) => record.includes(`pkg=${APP}`) && record.includes('Call the bank'));
  }
  if (!rang) console.log((await shell(`dumpsys alarm | grep -A 6 ${APP} | head -n 60; date`)).slice(0, 4000));
  check(rang, 'the reminder rang on its day');
  await launch();

  // The next day: tomorrow's two are on Today, the one of yesterday is not.
  await today();
  await reveal(row('Call the bank'));
  check(await has(row('Renew passport')), 'tomorrow’s goals are on Today the next day');
  check(!(await has(row(gift))), 'yesterday’s goal is not');
  const morning = await index();
  await mark('Call the bank', 'Done');
  await sleep(1000);
  check((await index()) > morning + 5, 'a High goal adds more than a normal one');
  await shot('today-next-day');

  // Moved to another day it leaves Today and keeps nothing behind.
  await once();
  await find('Today');
  await tap(edit('Renew passport'));
  await find('Edit goal');
  await shot('edit-goal');
  await inForm('Tomorrow');
  await tap('Tomorrow');
  await save('Save changes');
  await find('Tomorrow');
  await tap(/^Past 1$/);
  await reveal(answerOf(gift));
  await find('Yesterday');
  await shot('once-list');
  await today();
  await reveal(row('Call the bank'));
  check(!(await has(row('Renew passport'))), 'a goal moved to tomorrow leaves Today');

  // Dark, then large text.
  await go('profile');
  const dark = (node) => node.type.endsWith('Switch') && node.desc === 'Dark mode';
  await reveal(dark);
  await tap(dark);
  await sleep(1200);
  await phone.back();
  await once();
  await shot('once-list-dark');
  await tap('New goal');
  await sleep(1000);
  await shot('goal-form-dark');
  await phone.back();
  await sleep(700);

  await shell('settings put system font_scale 1.45');
  await sleep(3000);
  await today();
  await reveal(row('Call the bank'));
  await shot('today-large');
  await once();
  await shot('once-large');
  await tap('New goal');
  await sleep(1000);
  await shot('goal-form-large');
  await phone.back();
  await shell('settings put system font_scale 1.0');
  await sleep(3000);

  // Made to repeat, it is a daily goal from then on.
  await once();
  await tap(edit('Renew passport'));
  await find('Edit goal');
  await tap('Daily');
  await save('Save changes');
  await tap(/^Daily, 1$/);
  await find(edit('Renew passport'));
  check(true, 'a one-day goal can be made to repeat');

  // Deleted, also after the app starts again.
  await once();
  await tap(edit('Call the bank'));
  await find('Edit goal');
  await inForm('Delete');
  check(!(await has('Archive')), 'a one-day goal has no Archive');
  await tap('Delete');
  await find('Delete this goal?');
  await shot('delete-question');
  await tap(/^delete$/i, { last: true });
  await gone('Edit goal');
  check(!(await has(answerOf('Call the bank'))), 'a deleted goal is gone');
  await kill();
  await launch();
  await once();
  await find(/^Past 1$/);
  check(!(await has(answerOf('Call the bank'))), 'it stays gone after a restart');
}
