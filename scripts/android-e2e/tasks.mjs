// One-time tasks on the emulator: against a local server that first has no tasks route, with the
// connection cut in between (PART=account), and in offline mode across midnight (PART=offline).
// Each part has its own emulator. Pictures land in $OUT.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import * as phone from './phone.mjs';

const { APP, adb, find, gone, has, launch, kill, openLink, shell, shot, sleep, swipe, tap } = phone;

const DAY = 86_400;
const user = { id: 'river', name: 'River', email: 'river@example.invalid', createdAt: new Date().toISOString() };
const token = randomBytes(32).toString('hex');
let supported = false;
let tasks = [];
const writes = [];

const server = createServer({ key: readFileSync('local.key'), cert: readFileSync('local.crt') }, async (req, res) => {
  const path = req.url.split('?')[0].slice(4);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const reply = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (path === '/auth/login') return reply({ token, user });
  if (path === '/auth/me') return reply({ user });
  if (path === '/auth/providers') return reply({ googleEnabled: false });
  if (path === '/goals') return reply({ goals: [], checkIns: [] });
  if (path === '/reminders') return reply({ reminders: [] });
  if (path === '/collections') return reply({ collections: [] });
  if (path.startsWith('/tasks') && supported) {
    const id = path.slice('/tasks/'.length);
    if (req.method !== 'GET') writes.push([req.method, id, input]);
    if (req.method === 'PATCH') tasks = tasks.map((task) => (task.id === id ? { ...task, ...input } : task));
    return reply(req.method === 'GET' ? { tasks } : { task: tasks.find((task) => task.id === id) });
  }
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
const tick = (title) => (node) => node.desc === title && node.type.endsWith('CheckBox');
const ticked = (title, on) => (node) => tick(title)(node) && node.checked === on;
const edit = (title) => (node) => node.desc.startsWith(`Edit ${title}`);
const remindMe = (node) => node.desc === 'Remind me' && node.type.endsWith('Switch');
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
  await find('Overview');
  for (let look = 0; look < 24; look++) {
    const node = await has(query, look ? 0 : 3000);
    if (node && node.y > 160 && node.y < 1300) return node;
    const up = look > 7 && look < 18;
    await swipe(360, up ? 600 : 1150, 360, up ? 1150 : 600, 800);
    await sleep(700);
  }
  throw new Error(`Not on this page: ${query}`);
}
async function page(path, landmark) {
  await go(path);
  await find(landmark, { timeout: 30_000 });
  await sleep(700);
}
const today = () => page('', 'Collections');
const plans = () => page('plans', /^Daily · /);
async function once() {
  await plans();
  await tap(/^Once · /);
  await find('One day only');
}
async function inSheet(query) {
  for (let i = 0; i < 4; i++) {
    const node = await has(query, 500);
    if (node && node.y < 1330) return;
    await swipe(350, 1190, 350, 720, 600);
    await sleep(600);
  }
  await find(query);
}
const marked = (title, priority) => (node) => edit(title)(node) && node.desc.includes(`${priority} priority`);

async function save(label) {
  await tap(label);
  await gone(label);
  await sleep(700);
}

try {
  server.listen(9443, '127.0.0.1');
  await shell('wm size 720x1600; wm density 280; settings put secure autofill_service null; cmd uimode night no');
  await phone.startDriver();
  phone.installApp(process.env.APK);
  await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);

  await (process.env.PART === 'account' ? account() : offline());
} catch (error) {
  await shot('failure').catch(() => {});
  console.log(await phone.outline().catch(() => ''));
  // Made up in this run: what the phone holds of the task list and of unsent changes.
  console.log(await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select key, substr(value, 1, 700) from catalystLocalStorage where key like '%:tasks' or key like '%utbox%'"`).catch(() => ''));
  throw error;
} finally {
  server.close();
  server.closeAllConnections();
}

async function account() {
  // ---- A server from before tasks ----
  await launch();
  await find('Continue offline', { timeout: 60_000 });
  await field(0);
  await phone.type(user.email);
  await field(1);
  await phone.type(randomBytes(12).toString('hex')).catch(() => { throw new Error('Could not fill password'); });
  await phone.key('KEYCODE_ENTER');
  await find('Collections', { timeout: 45_000 });
  await reveal('Today’s goals');
  await sleep(1500);
  check(!(await has('Tasks')), 'no Tasks group on Today without the route');
  await plans();
  check(!(await has(/^Once · /)), 'no Once pill without the route');
  await tap('New goal');
  await find('Repeat');
  check(!(await has('Once')), 'the goal form has no Once without the route');
  await shot('old-server');
  await phone.back();

  // ---- The same once the server has tasks; a tick made offline survives a restart ----
  supported = true;
  const at = new Date().toISOString();
  tasks = [{ id: '11111111-1111-4111-8111-111111111111', title: 'Water the plants', dateKey: await dayOf(0), doneAt: null, remindAt: null, createdAt: at, updatedAt: at }];
  await kill();
  await launch();
  await reveal(tick('Water the plants'));
  await sleep(1000);
  await disconnect();
  await kill();
  await launch();
  await reveal(marked('Water the plants', 'Medium'));
  await shot('old-cache');
  await tap(edit('Water the plants'));
  await find('Edit task');
  await inSheet('High');
  await tap('High');
  await save('Save changes');
  await find(marked('Water the plants', 'High'));
  await tap(tick('Water the plants'));
  await find(ticked('Water the plants', true));
  await shot('offline-tick');
  check(writes.length === 0, 'nothing reached the server while offline');
  await kill();
  await launch();
  await reveal(ticked('Water the plants', true));
  await find(marked('Water the plants', 'High'));
  check(true, 'the offline tick is still there after a restart');
  await connect();
  await shell('input keyevent KEYCODE_HOME');
  await sleep(1500);
  await launch();
  for (let look = 0; look < 60 && writes.length === 0; look++) await sleep(1000);
  check(writes.length === 1 && writes[0][0] === 'PATCH' && Boolean(writes[0][2].doneAt), 'the tick reached the server once');
  check(writes[0][2].weight === 8 && Object.keys(writes[0][2]).length === 2, 'only the new priority and tick reached the server');

}

/** Everything on the phone, no server. */
async function offline() {
  await disconnect();
  // Morning, before the 9:00 AM reminder.
  await setClock(0, '08:00:00');
  await launch();
  await tap('Continue offline', { timeout: 60_000 });
  await find('Use offline');
  await tap('Continue offline', { last: true });
  await find('Collections', { timeout: 45_000 });

  await plans();
  await find('Every day');
  await shot('plans-daily');
  await tap(/^Weekly · /);
  await find('Once a week, Mon to Sun');
  await tap(/^Monthly · /);
  await find('Once a month');
  await tap(/^Once · /);
  await find('One day only');
  await find('No open tasks.');
  await shot('once-empty');

  await tap('New task');
  await field(0);
  await phone.type('Call the bank');
  await phone.back();
  await sleep(500);
  await field(1);
  await shell('input keyevent KEYCODE_MOVE_END 67 67 67 67 67 67 67');
  await phone.type('Finance');
  await phone.back();
  await sleep(500);
  await inSheet('High');
  await tap('High');
  await shot('task-form');
  await inSheet(remindMe);
  await tap(remindMe);
  await inSheet('9:00 AM');
  await tap('9:00 AM');
  await sleep(700);
  await shot('task-form-reminder');
  await save('Add task');
  await find('Tomorrow');
  await find(marked('Call the bank', 'High'));
  const bank = await find(edit('Call the bank'));
  check(bank.desc.includes('Finance') && bank.desc.includes('9:00 AM'), 'category and reminder on the task');
  await shot('once-tomorrow');
  await tap(edit('Call the bank'));
  await find('Edit task');
  await inSheet('Low');
  await tap('Low');
  await save('Save changes');
  await find(marked('Call the bank', 'Low'));
  await today();
  await reveal('Tasks');
  await sleep(800);
  check(!(await has(tick('Call the bank'))), 'a task for tomorrow is not on Today');

  await tap('New task');
  await field(0);
  await phone.type('Buy a birthday gift for the whole family');
  await phone.back();
  await sleep(400);
  await inSheet('High');
  await tap('High');
  await shot('task-form-from-today');
  await save('Add task');
  await find(tick('Buy a birthday gift for the whole family'));
  await tap(tick('Buy a birthday gift for the whole family'));
  await find(ticked('Buy a birthday gift for the whole family', true));
  await shot('today-ticked');
  await tap(tick('Buy a birthday gift for the whole family'));
  await find(ticked('Buy a birthday gift for the whole family', false));
  check(true, 'a tick can be taken back');

  // The goal form turns into the task form and keeps the title.
  await plans();
  await tap(/^Daily · /);
  await tap('New goal');
  await field(0);
  await phone.type('Renew passport');
  await phone.back();
  await sleep(400);
  await inSheet('High');
  await tap('High');
  if (!(await has('Once'))) {
    await swipe(350, 620, 350, 1160, 600);
    await sleep(500);
  }
  await shot('goal-form');
  await tap('Once');
  await find('Pick date');
  check(await has((node) => node.type.endsWith('EditText') && node.text === 'Renew passport'), 'Once keeps the title');
  await shot('goal-form-once');
  await tap('Pick date');
  await sleep(1000);
  await shot('pick-date');
  await phone.back();
  await sleep(700);
  await save('Add task');
  await tap(/^Once · /);
  await find(marked('Renew passport', 'High'));

  // The reminder set yesterday fires with the app in the background. A force-stop would cancel it.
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
  await kill();
  await launch();
  await find('Collections', { timeout: 45_000 });

  // The next day: the two of tomorrow are due, the older one says Yesterday.
  await today();
  await reveal(marked('Call the bank', 'Low'));
  await find((node) => node.desc.includes('Yesterday') || node.text === 'Yesterday');
  check(await has(tick('Renew passport')), 'tomorrow’s tasks are on Today the next day');
  await shot('today-next-day');
  await tap(tick('Call the bank'));
  await find(ticked('Call the bank', true));
  // Moved to another day it leaves Today.
  await tap(edit('Renew passport'));
  await find('Edit task');
  await shot('edit-task');
  await tap('Tomorrow');
  await save('Save changes');
  check(!(await has(tick('Renew passport'))), 'a task moved to tomorrow leaves Today');
  await once();
  await find('Overdue');
  await tap(/^Show done/);
  await find(ticked('Call the bank', true));
  await find(marked('Call the bank', 'Low'));
  await shot('once-list');

  // Dark, then large text.
  await go('profile');
  const dark = (node) => node.type.endsWith('Switch') && node.desc === 'Dark mode';
  await reveal(dark);
  await tap(dark);
  await sleep(1200);
  await phone.back();
  await once();
  await shot('once-list-dark');
  await tap(edit('Renew passport'));
  await find('Edit task');
  await inSheet(remindMe);
  await shot('task-form-dark');
  await tap(remindMe);
  await inSheet('9:00 AM');
  await shot('task-reminder-dark');
  await phone.back();
  await sleep(700);
  await today();
  await reveal(tick('Buy a birthday gift for the whole family'));
  await shot('today-dark');

  await shell('settings put system font_scale 1.45');
  await sleep(3000);
  await today();
  await reveal(tick('Buy a birthday gift for the whole family'));
  await reveal(marked('Call the bank', 'Low'));
  await shot('today-large');
  await once();
  const filter = await find(/^Daily · /);
  await swipe(610, filter.y, 110, filter.y, 500);
  await shot('once-large');
  await swipe(110, filter.y, 610, filter.y, 500);
  await tap(edit('Renew passport'));
  await find('Edit task');
  await shot('task-form-large');
  await inSheet('Delete');
  await shot('task-priority-large');
  await phone.back();
  await sleep(700);
  await tap(/^Weekly · /);
  await tap('New goal');
  await sleep(1000);
  await shot('goal-form-large');
  await phone.back();
  await shell('settings put system font_scale 1.0');
  await sleep(3000);

  // Deleted, also after the app starts again.
  await once();
  await tap(edit('Renew passport'));
  await find('Edit task');
  await inSheet('Delete');
  await tap('Delete');
  await find('Delete this task?');
  await shot('delete-question');
  await tap(/^delete$/i, { last: true });
  await gone('Edit task');
  check(!(await has(edit('Renew passport'))), 'a deleted task is gone');
  await kill();
  await launch();
  await find('Collections', { timeout: 45_000 });
  await once();
  await find(edit('Buy a birthday gift for the whole family'));
  check(!(await has(edit('Renew passport'))), 'it stays gone after a restart');
}
