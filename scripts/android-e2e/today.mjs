// The Today page and the bottom bar on the emulator, one part per emulator. `graph` and `page` press
// everything and check what the phone shows and sends, `move` records scrolling and tab changes and
// measures the frames, `colors`, `worlds` and `sizes` take pictures. What fails is reported with a
// picture and the rest goes on.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { frames, measurePill, measureToday, slips, record, screen, stills } from './film.mjs';
import * as phone from './phone.mjs';
import { ask, server, setWorld, slow, social, today, user, writes, wrote } from './world.mjs';

const { APP, OUT, adb, find, gone, has, kill, launch, openLink, shell, shot, sleep, tap, tapAt } = phone;

// ---- Reporting ----

const results = [];
function check(ok, what) {
  if (!ok) throw new Error(what);
  console.log('   ok', what);
}
const equal = (actual, expected, what) => check(actual === expected, `${what}: expected ${expected}, got ${actual}`);
const note = (text) => { console.log('  ', text); results.at(-1)?.notes.push(text); };
async function step(name, task) {
  console.log(`-- ${name}`);
  const result = { name, ok: true, notes: [] };
  results.push(result);
  try {
    await task();
    console.log(`ok ${name}`);
  } catch (error) {
    result.ok = false;
    result.notes.push(error.message);
    console.log(`FAILED ${name}: ${error.stack}`);
    await shot(`FAILED_${name.replace(/\W+/g, '-').slice(0, 50)}`, 0).catch(() => {});
    console.log(await phone.outline().catch(() => 'no outline'));
    // The next step starts from a fresh app with a connection.
    slow.ms = 0;
    await connect().catch(() => {});
    await shell('input motionevent UP 1 1').catch(() => {});
    await restart().catch((reason) => console.log(reason.message));
  }
}

// ---- The phone ----

/** The screen in dp and how many pixels one dp is. */
const view = { width: 0, height: 0, scale: 0 };
async function setScreen(width, height, density) {
  await shell(`wm size ${width}x${height}; wm density ${density}`);
  Object.assign(view, { scale: density / 160, width: width / (density / 160), height: height / (density / 160) });
  await sleep(1500);
}
const swipeDp = (x1, y1, x2, y2, ms) => phone.swipe(...[x1, y1, x2, y2].map((dp) => Math.round(dp * view.scale)), ms);
const finger = (action, x, y) => shell(`input motionevent ${action} ${Math.round(x * view.scale)} ${Math.round(y * view.scale)}`);
/** One stroke of a finger as a shell line. Every move is sent, also when the app is busy, unlike with
 * `input swipe`, which then sends only down and up: something no real finger does. */
const stroke = (x1, y1, x2, y2, moves = 6) => {
  const at = (part) => `${Math.round((x1 + (x2 - x1) * part) * view.scale)} ${Math.round((y1 + (y2 - y1) * part) * view.scale)}`;
  return [`DOWN ${at(0)}`, ...Array.from({ length: moves }, (_, index) => `MOVE ${at((index + 1) / moves)}`), `UP ${at(1)}`].map((event) => `input motionevent ${event}`).join('; ');
};
const inDp = (node) => ({ left: node.box[0] / view.scale, top: node.box[1] / view.scale, right: node.box[2] / view.scale, bottom: node.box[3] / view.scale, x: node.x / view.scale, y: node.y / view.scale });

const connect = () => adb('reverse', 'tcp:9443', 'tcp:9443');
async function disconnect() {
  await adb('reverse', '--remove', 'tcp:9443');
  // The tunnel keeps the connections it already has.
  server.closeAllConnections();
}

const TABS = ['Today', 'Plans', 'Gym', 'Nutrition', 'Analytics'];
const tabIn = (screenNodes, name) => screenNodes.filter((node) => node.desc === name && node.clickable && node.y > (view.height - 110) * view.scale).at(-1);
const isTab = (name) => (node) => node.desc === name && node.clickable && node.y > (view.height - 110) * view.scale;
/** The top edge of the bar; its tabs stand 8 dp inside. */
const barTop = async () => inDp(await find(isTab('Plans'))).top - 8;

async function restart() {
  await kill();
  await launch();
  await find(isTab('Today'), { timeout: 60_000 });
  await find(/^[\d,]+$|^—$/, { timeout: 30_000 });
  await sleep(800);
}
async function begin(world, notes) {
  await kill();
  await setWorld(world, notes);
  const answered = writes.length > 0;
  writes.length = 0;
  await restart();
  // The list keeps the order it opened with, here from the last world's answers, until it opens again.
  if (answered) await restart();
  await shownAs(await indexNow());
}
async function page(path, landmark) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await openLink(`progressgraph-staging:///${path}`);
    if (await has(landmark, 10_000)) break;
    console.log(`The link to /${path} was lost; once more`);
  }
  await find(landmark);
  await sleep(700);
}

/** The big number on the ribbon and the words beside it. */
function headlineIn(screenNodes) {
  const big = screenNodes
    .filter((node) => /^(−?[\d,]+|—)$/.test(node.text) && node.box[1] < 200 * view.scale)
    .sort((a, b) => (b.box[3] - b.box[1]) - (a.box[3] - a.box[1]))[0];
  const words = big && screenNodes.find((node) => /( days| all time|since .+|your ghost)$/.test(node.text) && node.box[0] >= big.box[2] - 2 && node.y > big.box[1] && node.y < big.box[3] + 8 * view.scale);
  return { number: big?.text ?? null, words: words?.text ?? null };
}
const headline = async () => headlineIn(await phone.nodes());
async function until(what, test, timeout = 12_000) {
  for (const end = Date.now() + timeout; ;) {
    const found = await test();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Never came: ${what}`);
    await sleep(200);
  }
}
async function shownAs(number, words, timeout = 15_000) {
  let last;
  await until(`${number}${words ? ` ${words}` : ''}`, async () => {
    last = await headline();
    return last.number === number && (!words || last.words === words);
  }, timeout).catch(() => { throw new Error(`The ribbon should say ${number} ${words ?? ''}, it says ${last.number} ${last.words}`); });
}
/** Every different headline seen for a while: a number that jumps and comes back shows here. */
async function seen(ms) {
  const found = [];
  for (const end = Date.now() + ms; Date.now() < end;) {
    const { number } = await headline();
    if (found.at(-1) !== number) found.push(number);
  }
  return found;
}

const count = (value) => Math.round(value).toLocaleString('en-US');
const scores = (range = '30d') => ask('/analytics', { range, cadence: 'all', dateKey: today() });
const indexNow = async () => count((await scores()).points.at(-1).index);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const shortDate = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8))}`;
const fullDate = (key) => `${WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()]}, ${shortDate(key)}`;

const answers = (title) => `Status for ${title}`;
const row = (title) => (node) => node.desc === title || node.desc.startsWith(`${title}, `);
const ghost = (node) => node.desc === 'Ghost' && node.clickable;
/** Taps an answer of the goal that is open. */
async function answer(title, word) {
  await phone.settled(answers(title));
  const { box } = await find(answers(title));
  const choice = await find((node) => (node.desc === word || node.desc === `${word}, tap to clear`) && node.y >= box[1] && node.y <= box[3]);
  await tapAt(choice.x, choice.y);
}

/** Scrolls until it stands between the folded ribbon and the bar. */
async function reveal(query, { top = 130, bottom } = {}) {
  const floor = bottom ?? (await barTop()) - 4;
  for (let look = 0; look < 26; look++) {
    const node = await has(query, look ? 0 : 1500);
    const at = node && inDp(node);
    if (at && at.y > top && at.bottom < floor) return node;
    const up = at ? at.y <= top : look > 9 && look < 20;
    await swipeDp(view.width / 2, view.height * (up ? 0.45 : 0.72), view.width / 2, view.height * (up ? 0.72 : 0.45), 600);
    await sleep(500);
  }
  throw new Error(`Not on this page: ${query}`);
}
async function toTop() {
  for (let look = 0; look < 6; look++) await swipeDp(view.width / 2, view.height * 0.4, view.width / 2, view.height * 0.8, 300);
  await sleep(900);
}
async function toEnd() {
  for (let look = 0; look < 7; look++) await swipeDp(view.width / 2, view.height * 0.75, view.width / 2, view.height * 0.3, 300);
  await sleep(1200);
  if (await keyboard()) throw new Error('Scrolling opened the keyboard');
}

async function signIn() {
  await launch();
  await find('Continue offline', { timeout: 60_000 });
  const field = (index) => phone.focus(async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'))[index]);
  await field(0);
  await phone.type(user.email);
  await field(1);
  await phone.type(randomBytes(12).toString('hex')).catch(() => { throw new Error('Could not fill password'); });
  await phone.key('KEYCODE_ENTER');
  await find(isTab('Today'), { timeout: 60_000 });
}

/** Dark mode and Material You, by their switches in Profile. */
async function setLook({ dark, you }) {
  await page('profile', 'Sign in on a computer');
  for (const [name, on] of [['Dark mode', dark], ['Material You', you]]) {
    const toggle = (node) => node.desc === name && node.type.endsWith('Switch');
    const node = await reveal(toggle, { top: 90, bottom: view.height - 40 });
    if (node.checked !== on) {
      await tap(toggle);
      await until(`${name} ${on ? 'on' : 'off'}`, async () => (await find(toggle)).checked === on);
    }
  }
  await phone.back();
  await restart();
}

// ---- What is pressed ----

async function keyboard() {
  const text = await shell('dumpsys window | grep -iE "InsetsSource.*(ime|type=ITYPE_IME)" | head -n 4');
  const frame = text.split('\n').filter((line) => /visible=true/.test(line)).map((line) => line.match(/frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)?.slice(1).map(Number)).find((box) => box && box[3] > box[1]);
  return frame ? frame[1] / view.scale : null;
}

/** The pill against the tab it should stand on, measured on the screen's own pixels. */
async function pillOn(name) {
  const tab = inDp(tabIn(await phone.nodes(), name));
  const shown = await screen();
  const pillRow = tab.top + 6;
  const primary = [...shown.at(Math.round(tab.x * view.scale), Math.round(pillRow * view.scale))];
  const pill = measurePill(shown, { scale: view.scale, pillRow, primary });
  check(pill, `the bar has one pill, at ${name}`);
  const off = Math.abs((pill.left + pill.right) / 2 - tab.x);
  check(off < 2 && pill.right - pill.left < tab.right - tab.left, `the pill stands on ${name}, ${off.toFixed(1)} dp from its middle`);
}

async function graph() {
  await setScreen(780, 1688, 320);
  await signIn();
  await begin('full');

  await step('opens with the index, the streak and the first goal left', async () => {
    const { points } = await scores();
    await shownAs(count(points.at(-1).index), `+${count(points.at(-1).index - 100)} in 30 days`);
    await find(fullDate(today()));
    const { streakDays } = await ask('/widget/summary', { dateKey: today() });
    await find(`${count(streakDays)} day streak`);
    await find(/42 more to reach 700/);
    await find(answers('No phone after 10 PM'));
    await find(row('Vocabulary cards'));
    await reveal('Water the plants, 9:00 PM');
    await reveal('Call family, Done');
    await toTop();
    await shot('opened');
  });

  await step('an answer counts at once and opens the next goal', async () => {
    slow.ms = 4000;
    await answer('No phone after 10 PM', 'Done');
    const started = Date.now();
    await shownAs('666', '+566 in 30 days', 3500);
    note(`666 after ${Date.now() - started} ms, with the server still ${wrote('/checkins').length ? 'answered' : 'silent'}`);
    equal(wrote('/checkins').length, 0, 'answers the server had settled by then');
    await find(answers('Vocabulary cards'), { timeout: 2000 });
    await until('the answer on the server', () => wrote('/checkins').length === 1, 20_000);
    slow.ms = 700;
    equal((await seen(9000)).join(' '), '666', 'the number while the server catches up');
    slow.ms = 0;
    equal(await indexNow(), '666', 'the index on the server');
    await answer('Vocabulary cards', 'Semi');
    await find(answers('Water the plants'));
    equal((await seen(3500)).join(' '), '666', 'Semi adds nothing');
    await answer('Water the plants', 'Miss');
    await shownAs('661');
    equal((await seen(5000)).join(' '), '661', 'Miss takes its weight');
    await gone(/^Status for /);
    check(true, 'with nothing left no goal is open');
    await shot('all-answered');
  });

  await step('the same answer again clears it', async () => {
    await tap(row('No phone after 10 PM'));
    await answer('No phone after 10 PM', 'Done');
    await shownAs('653');
    await find(answers('No phone after 10 PM'));
    await until('the cleared answer on the server', () => writes.some(([method, path]) => method === 'DELETE' && path === '/checkins'));
    equal((await seen(5000)).join(' '), '653', 'a cleared answer stays cleared');
    await answer('No phone after 10 PM', 'Miss');
    await shownAs('645');
    await reveal(row('No phone after 10 PM'), { top: 0 });
    await tap(row('No phone after 10 PM'));
    await answer('No phone after 10 PM', 'Done');
    await shownAs('661');
    equal((await seen(5000)).join(' '), '661', 'from Miss to Done is twice the weight');
  });

  await step('a weekly goal counts the same way', async () => {
    await reveal(row('Call family'));
    await tap(row('Call family'));
    await reveal(answers('Call family'));
    await answer('Call family', 'Done');
    await until('the cleared week on the server', async () => (await indexNow()) === '656');
    await toTop();
    await shownAs('656');
    equal((await seen(4000)).join(' '), '656', 'a cleared week');
    await reveal(answers('Call family'));
    await answer('Call family', 'Done');
    await until('the week on the server', async () => (await indexNow()) === '661');
    await toTop();
    await shownAs('661');
  });

  await begin('full');
  await step('quick answers on a slow connection never jump back', async () => {
    // Shorter than the sync strip waits before it shows; what it covers is tested offline.
    slow.ms = 900;
    await answer('No phone after 10 PM', 'Done');
    await shownAs('666');
    const watched = [];
    for (const title of ['Vocabulary cards', 'Water the plants']) {
      await sleep(700);
      await answer(title, 'Done');
      watched.push(...await seen(1200));
    }
    watched.push(...await seen(12_000));
    slow.ms = 0;
    const steps = watched.filter((number, index) => number !== watched[index - 1]);
    note(`the number went ${steps.join(', ')}`);
    equal(steps.at(-1), '676', 'the number in the end');
    equal(await indexNow(), '676', 'the index on the server');
    check(steps.every((number, index) => !index || Number(number) >= Number(steps[index - 1])), 'it only rises');
  });

  await begin('full');
  await step('another range knows an answer the server does not have yet', async () => {
    const week = (await scores('7d')).points.at(-1).index;
    await tap('7 days');
    await shownAs(count(week));
    await tap('30 days');
    await shownAs('658');
    await disconnect();
    await answer('No phone after 10 PM', 'Done');
    await shownAs('666');
    await tap('7 days');
    await shownAs(count(week + 8), undefined, 5000);
    await tap('30 days');
    await shownAs('666', undefined, 5000);
    await connect();
    await phone.key('KEYCODE_HOME');
    await sleep(1500);
    await launch();
    await until('the answer on the server', () => wrote('/checkins').length === 1, 60_000);
  });
  await begin('full');

  await begin('full');
  await step('Ghost is off, on after a press, and off again', async () => {
    equal((await find(ghost)).checked, false, 'Ghost at first');
    await tap(ghost);
    await shownAs('246', 'ahead of your ghost');
    equal((await find(ghost)).checked, true, 'Ghost after a press');
    await find('412');
    await shot('ghost');
    await tap(ghost);
    await shownAs('658', '+558 in 30 days');
    equal((await find(ghost)).checked, false, 'Ghost after another press');
  });

  await step('each range', async () => {
    for (const [name, range, words] of [['7 days', '7d', 'in 7 days'], ['90 days', '90d', 'in 90 days'], ['All time', 'all', 'all time'], ['30 days', '30d', 'in 30 days']]) {
      const index = (await scores(range)).points.at(-1).index;
      await tap(name);
      await shownAs(count(index), `+${count(index - 100)} ${words}`);
      check((await find(name)).checked, `${name} is chosen`);
      equal((await find(ghost)).enabled, range !== 'all', `Ghost can be pressed for ${name}`);
      await shot(`range-${range}`);
    }
  });

  await step('a finger on the graph shows that day', async () => {
    const { points, ghost: other } = await scores();
    const x = (index) => 22 + (index * (view.width - 72 - 22)) / (points.length - 1);
    const drag = async (from, to) => {
      await finger('DOWN', x(from), 330);
      for (let place = 1; place <= 5; place++) await finger('MOVE', x(from + ((to - from) * place) / 5), 330);
      await sleep(500);
    };
    await drag(16, 6);
    await find(fullDate(points[6].periodKey));
    await shownAs(count(points[6].index), `+${count(points[6].index - 100)} since ${shortDate(points[0].periodKey)}`);
    check(!(await has(/day streak$/)), 'the streak makes way for the day');
    await shot('finger', 0);
    await finger('MOVE', x(20), 332);
    await find(fullDate(points[20].periodKey));
    await shownAs(count(points[20].index));
    await finger('UP', x(20), 332);
    await find(fullDate(today()));
    await shownAs('658', '+558 in 30 days');
    check(true, 'letting go returns to today');

    await tap(ghost);
    await shownAs('246');
    await drag(12, 6);
    await shownAs(count(Math.abs(points[6].index - other.points[6].index)), 'behind your ghost');
    await find(`Ghost ${count(other.points[6].index)}`);
    await find(`You ${count(points[6].index)}`);
    await shot('finger-ghost', 400);
    await finger('UP', x(6), 330);
    await shownAs('246', 'ahead of your ghost');
    await tap(ghost);
    await shownAs('658');
  });

  await step('scrolling starts on the graph too, and the foot opens it again', async () => {
    await swipeDp(200, 400, 200, 60, 700);
    await swipeDp(200, 500, 200, 200, 700);
    const foot = await find(/^Open the graph/);
    await shot('folded');
    check(/658/.test(foot.desc), 'the foot says the index');
    await tap(/^Open the graph/);
    await gone(/^Open the graph/);
    await find(/^Status for /);
    await shownAs('658');
  });

}

async function pageAndBar() {
  await setScreen(780, 1688, 320);
  await signIn();
  await begin('full');
  await step('water, one glass more and one less', async () => {
    await reveal('Add 250 ml of water');
    await find('1 of 2.5 L');
    await tap('Add 250 ml of water');
    await find('1.25 of 2.5 L');
    await until('the glass on the server', () => wrote('/nutrition/water').length === 1);
    await shot('water-more');
    await tap('Take back the last water');
    await find('1 of 2.5 L');
    await tap('Take back the last water');
    await find('0.75 of 2.5 L');
    await sleep(3000);
    await find('0.75 of 2.5 L');
    equal((await ask('/nutrition/logs', { dateKey: today() })).summary.waterMl, 750, 'water on the server');
    for (let glass = 0; glass < 3; glass++) await tap('Take back the last water');
    await find('0 of 2.5 L');
    equal((await find('Take back the last water')).enabled, false, 'with no water there is nothing to take back');
    await shot('water-none');
  });

  await begin('full');
  await step('writing saves itself', writing);
  await begin('full', { note: 'A good day', gratitude: 'Rain' });
  await step('Reflection and Gratitude: by tap, by swipe and by dragging the switch', switching);
  await step('every tab opens its page under the bar', tabs);
  await begin('full');
  await step('answers made offline count, stay and are sent later', offline);
  await begin('full');
  await step('offline, one goal after another can be answered', offlineInARow);
  await connect();
  await begin('full');
  await step('a friend request shows on the chat button', requests);
}

const REFLECTION = 'How was today?';
const GRATITUDE = 'What are you grateful for?';
const area = (label) => (node) => node.type.endsWith('EditText') && [node.desc, node.hint, node.text].includes(label);
const side = (name) => (node) => node.desc === name && node.clickable;
/** In sight, as the pager keeps both fields side by side. */
const inSight = (node) => node && node.box[0] >= 0 && node.box[2] <= view.width * view.scale + 1 && node.box[2] - node.box[0] > 200 * view.scale;
const noteText = async () => (await ask('/notes', { dateKey: today() })).note;

async function writing() {
  await reveal(side('Gratitude'));
  // The field is below its switch: at the page's end it is clear of the bar.
  await toEnd();
  await tap(area(REFLECTION));
  await until('the keyboard', keyboard);
  await sleep(1000);
  await phone.type('Everything before lunch');
  const top = await keyboard();
  const field = inDp((await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.focused));
  note(`keyboard from ${top?.toFixed(0)} dp, the field from ${field.top.toFixed(0)} to ${field.bottom.toFixed(0)} dp`);
  check(top !== null && field.top + 46 <= top, 'the line being written is above the keyboard');
  check(field.bottom <= top + 1, 'the keyboard does not cover the field');
  check(!tabIn(await phone.nodes(), 'Plans'), 'the bar hides while typing');
  await shot('typing', 0);
  await until('the words on the server', async () => (await noteText())?.content === 'Everything before lunch');
  check(true, 'what was typed is sent by itself');
  await find('Saved');
  await phone.back();
  await find(isTab('Plans'));
  check(true, 'the bar is back after typing');

  await tap(side('Gratitude'));
  await sleep(900);
  const second = await until('the Gratitude field', async () => { const node = await has(area(GRATITUDE)); return inSight(node) && node; });
  await tapAt(second.x, second.y);
  await until('the keyboard', keyboard);
  await sleep(800);
  await phone.type('A long walk');
  // Straight to the home screen, before the pause that saves.
  await phone.key('KEYCODE_HOME');
  await until('the gratitude on the server', async () => (await noteText())?.gratitude === 'A long walk');
  equal((await noteText()).content, 'Everything before lunch', 'the reflection beside it');
  await restart();
  await reveal(side('Gratitude'));
  await find((node) => node.type.endsWith('EditText') && node.text === 'Everything before lunch');
  await tap(side('Gratitude'));
  await find((node) => node.type.endsWith('EditText') && node.text === 'A long walk');
  check(true, 'both are there after the app was killed');
  await shot('written');
}

async function switching() {
  const reflects = () => until('Reflection', async () => inSight((await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.text === 'A good day')));
  const thanks = () => until('Gratitude', async () => inSight((await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.text === 'Rain')));
  await reveal(side('Gratitude'));
  await toEnd();
  const [first, second] = [inDp(await find(side('Reflection'))), inDp(await find(side('Gratitude')))];
  const edge = (shown, colored) => measurePill(shown, { scale: view.scale, pillRow: first.top + 9, primary: colored });
  const resting = await screen();
  const primary = [...resting.at(Math.round(first.x * view.scale), Math.round((first.top + 9) * view.scale))];
  const start = edge(resting, primary);
  check(start && Math.abs((start.left + start.right) / 2 - first.x) < 3, 'the switch stands on Reflection');
  await shot('switch-reflection');

  await tap(side('Gratitude'));
  await thanks();
  await tap(side('Reflection'));
  await reflects();
  check(true, 'by tap');

  const words = second.bottom + 60;
  // The field keeps a stroke's first moves, so a slow one turns the page only when it is long.
  const [right, left] = [view.width - 40, 40];
  const there = () => shell(stroke(right, words, left, words, 10));
  const back = () => shell(stroke(left, words, right, words, 10));
  for (let round = 0; round < 4; round++) {
    for (const [swipe, arrived] of [[there, thanks], [back, reflects]]) {
      await sleep(900);
      await swipe();
      await arrived();
    }
  }
  check(true, 'by swipe, each of 8');

  // No thumb is this quick, so one of them may stay on the other page, but none may rest between two.
  let turned = 0;
  for (let round = 0; round < 5; round++) {
    await sleep(900);
    await shell(`${stroke(right, words, left, words, 10)}; ${stroke(left, words, right, words, 10)}`);
    if (await reflects().then(() => true, () => false)) turned++;
    else {
      await shot('quick-swipes', 0);
      const rest = edge(await screen(), primary);
      check(rest && Math.abs((rest.left + rest.right) / 2 - second.x) < 3, 'a quick double swipe rests on a page');
      await tap(side('Reflection'));
      await reflects();
    }
  }
  check(turned >= 4, `there and straight back in one go, ${turned} of 5`);

  // The same for the page: a flick that starts on a goal or on the note only scrolls.
  let opened = 0;
  for (let round = 0; round < 10; round++) {
    const [from, to] = round % 2 ? [0.3, 0.75] : [0.75, 0.3];
    await shell(stroke(view.width / 2, view.height * from, view.width / 2, view.height * to, 4));
    await sleep(700);
    const open = (await phone.nodes()).find((node) => /^Status for /.test(node.desc));
    if (await keyboard() || (open && open.desc !== answers('No phone after 10 PM'))) { opened++; await shot('flick-opened', 0); break; }
  }
  equal(opened, 0, 'things opened by 10 flicks');
  await toEnd();
  await sleep(900);

  await finger('DOWN', first.x, first.y);
  for (let place = 1; place <= 4; place++) await finger('MOVE', first.x + ((second.x - first.x) * place) / 8, first.y);
  await sleep(500);
  const half = edge(await screen(), primary);
  await shot('switch-halfway', 0);
  note(`halfway the switch's pill is ${half ? `${half.left.toFixed(0)} to ${half.right.toFixed(0)} dp` : 'not in one piece'}, from ${start.left.toFixed(0)} to ${start.right.toFixed(0)}`);
  check(half && half.left > start.left + 30 && half.left < second.left, 'the pill follows the finger');
  for (let place = 5; place <= 8; place++) await finger('MOVE', first.x + ((second.x - first.x) * place) / 8, first.y);
  await finger('UP', second.x, first.y);
  await thanks();
  await shell(stroke(second.x, first.y, first.x, first.y));
  await reflects();
  check(true, 'by dragging the switch');
}

async function tabs() {
  await toTop();
  await pillOn('Today');
  const LANDMARKS = { Plans: /^Daily · /, Gym: 'Gym', Nutrition: 'Nutrition', Analytics: 'Analytics', Today: answers('No phone after 10 PM') };
  const top = await barTop();
  for (const name of ['Plans', 'Gym', 'Nutrition', 'Analytics', 'Today']) {
    await tap(isTab(name));
    await find((node) => node.y < top * view.scale && (LANDMARKS[name] instanceof RegExp ? LANDMARKS[name].test(node.text) || LANDMARKS[name].test(node.desc) : node.text === LANDMARKS[name] || node.desc === LANDMARKS[name]));
    await sleep(1800);
    await pillOn(name);
    await shot(`tab-${name.toLowerCase()}`, 0);
    await toEnd();
    const lowest = (await phone.nodes()).filter((node) => node.pkg === APP && (node.text || node.type.endsWith('EditText')) && inDp(node).top < top && !TABS.includes(node.text)).sort((a, b) => b.box[3] - a.box[3])[0];
    note(`${name} ends with “${(lowest.text || lowest.desc).slice(0, 40)}” at ${inDp(lowest).bottom.toFixed(0)} dp, the bar starts at ${top.toFixed(0)}`);
    await shot(`tab-${name.toLowerCase()}-end`, 0);
    check(inDp(lowest).bottom <= top + 1, `the last row of ${name} stands above the bar`);
    await toTop();
  }
}

async function offline() {
  await disconnect();
  await answer('No phone after 10 PM', 'Done');
  await shownAs('666');
  await sleep(3000);
  await shownAs('666');
  await shot('offline');
  equal(wrote('/checkins').length, 0, 'answers that reached the server');
  await restart();
  await shownAs('666', undefined, 25_000);
  await reveal('No phone after 10 PM, Done', { top: 0 });
  check(true, 'the answer is still there after the app was killed');
  await connect();
  await phone.key('KEYCODE_HOME');
  await sleep(1500);
  await launch();
  await until('the answer on the server', () => wrote('/checkins').length > 0, 60_000);
  await sleep(3000);
  equal(wrote('/checkins').length, 1, 'times it was sent');
  equal(wrote('/checkins')[0][2].status, 'done', 'what was sent');
  await toTop();
  equal((await seen(5000)).join(' '), '666', 'the number after syncing');
}

/** Answers one goal after another where it opens, as a thumb would, without scrolling. */
async function offlineInARow() {
  await disconnect();
  let index = 658;
  for (const [title, weight] of [['No phone after 10 PM', 8], ['Vocabulary cards', 5], ['Water the plants', 5]]) {
    await phone.settled(answers(title));
    await sleep(1000);
    const screenNodes = await phone.nodes();
    const row = inDp(screenNodes.find((node) => node.desc === answers(title)));
    const strip = screenNodes.find((node) => /^(Offline|Syncing|\d+ (waiting|couldn’t))/.test(node.text));
    note(`the answers of ${title} stand at ${row.top.toFixed(0)} to ${row.bottom.toFixed(0)} dp${strip ? `, “${strip.text}” at ${inDp(strip).top.toFixed(0)} to ${inDp(strip).bottom.toFixed(0)} dp` : ''}`);
    await shot(`offline-${title.split(' ')[0].toLowerCase()}`, 0);
    await answer(title, 'Done');
    index += weight;
    await shownAs(String(index), undefined, 6000).catch(() => { throw new Error(`Done for ${title} does nothing: something lies over it`); });
  }
}

async function requests() {
  await find('All chats');
  await page('social-setup', 'Continue');
  await sleep(1500);
  await tap('Continue');
  await tap('I saved it', { timeout: 45_000 });
  await gone('I saved it');
  social.incoming = [{ id: 'sky', username: 'sky', name: 'Sky', avatarUrl: null, bio: null, publicKey: null, keyVersion: 0 }];
  await restart();
  await find('All chats, 1 new', { timeout: 30_000 });
  await shot('chats-one-new');
  await tap('All chats, 1 new');
  await gone(isTab('Plans'));
  await shot('chats');
}

// ---- How it moves ----

/** Colors and places of the page at rest, which the frames are measured against. */
async function restingLook() {
  await toTop();
  const screenNodes = await phone.nodes();
  const box = inDp(screenNodes.find((node) => node.desc === answers('No phone after 10 PM')));
  const semi = inDp(screenNodes.find((node) => node.desc === 'Semi'));
  const plans = inDp(tabIn(screenNodes, 'Plans'));
  const active = inDp(tabIn(screenNodes, 'Today'));
  const figure = screenNodes.filter((node) => node.text === '658').sort((a, b) => b.box[3] - b.box[1] - (a.box[3] - a.box[1]))[0];
  const words = screenNodes.find((node) => node.text === '+558 in 30 days' && node.box[0] > figure.box[2] - 4);
  const shown = await screen();
  const color = (x, y) => [...shown.at(Math.round(x * view.scale), Math.round(y * view.scale))];
  const look = {
    ...view, barTop: plans.top - 8, pillRow: active.top + 6,
    clearX: 240, semiX: 205, semiHeight: semi.bottom - semi.top, numberRight: words.box[0] / view.scale - 4, numberHeight: 54,
    stage: color(5, 300), semi: color(205, semi.top + 6), primary: color(active.x, active.top + 6), ink: [0, 0, 0],
  };
  // The number's ink is the brightest or darkest color on the ribbon: what differs from it most.
  let furthest = 0;
  for (let y = inDp(figure).top; y < inDp(figure).bottom; y++) {
    for (let x = 20; x < look.numberRight; x++) {
      const pixel = color(x, y);
      const away = pixel.reduce((sum, value, index) => sum + Math.abs(value - look.stage[index]), 0);
      if (away > furthest) [furthest, look.ink] = [away, pixel];
    }
  }
  const rest = measureToday(shown, look);
  console.log('   at rest', JSON.stringify({ look, rest, answers: box.top }));
  check(rest.foot !== null && rest.answers !== null && rest.number !== null && rest.dot !== null, 'foot, answers, number and dot are found at rest');
  look.above = { number: rest.foot - rest.number, dot: rest.foot - rest.dot };
  return { look, rest };
}

async function scrolled(name, { look, rest }, task) {
  await shell(`dumpsys gfxinfo ${APP} reset > /dev/null`);
  const file = await record(name, task);
  const gfx = await shell(`dumpsys gfxinfo ${APP} | grep -E "Total frames|Janky frames:|percentile|Number (Missed|Slow)" | head -n 14`);
  const rows = [];
  for await (const frame of frames(file)) rows.push({ index: frame.index, time: frame.time, ...measureToday(frame, look) });
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ look, rest, rows }));
  const { faults, compared } = slips(rows, { look, rest });
  const places = new Set(rows.map((now) => Math.round(now.foot ?? 0)));
  note(`${name}: ${rows.length} frames, ${places.size} places of the foot; compared ${JSON.stringify(compared)}`);
  note(`gfxinfo (software drawing, so only for comparison): ${gfx.trim().replace(/\s*\n\s*/g, '; ')}`);
  // Pictures of the way, whatever the outcome: a little, halfway, just before the fold and folded.
  const closest = (foot) => rows.reduce((best, now) => (Math.abs((now.foot ?? 0) - foot) < Math.abs((best.foot ?? 0) - foot) ? now : best));
  await stills(file, `${name}_way`, [450, 330, 200, rest.foot - 388].map((foot) => closest(foot).index));
  if (faults.length) await stills(file, name, [faults[0], faults[Math.floor(faults.length / 2)], faults.at(-1)].flatMap(({ index }) => [Math.max(0, index - 1), index]));
  check(faults.length === 0, `nothing slips while it moves (${faults.length} of ${rows.length} frames: ${faults.slice(0, 6).map(({ index, what }) => `${index} ${what}`).join('; ')})`);
  check(compared.answers > 8 && compared.number > 4 && compared.dot > 4 && compared.folded > 8, 'enough frames show it on its way and folded');
}

async function move() {
  // Sizes that divide by 16, so the recording has the screen's own pixels.
  await setScreen(768, 1664, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  await begin('full');
  let resting;
  await step('the page at rest can be measured', async () => { resting = await restingLook(); });
  if (!resting) return;
  const middle = view.width / 2;

  await step('slow scrolling up and down', () => scrolled('scroll-slow', resting, async () => {
    for (const [from, to] of [[700, 420], [700, 420], [700, 420]]) { await swipeDp(middle, from, middle, to, 1800); await sleep(200); }
    for (const [from, to] of [[300, 600], [300, 600], [300, 600]]) { await swipeDp(middle, from, middle, to, 1800); await sleep(200); }
  }));
  await toTop();
  await step('fast scrolling up and down', () => scrolled('scroll-fast', resting, async () => {
    for (let round = 0; round < 4; round++) {
      await swipeDp(middle, 700, middle, 250, 110);
      await sleep(round % 2 ? 250 : 900);
      await swipeDp(middle, 250, middle, 700, 110);
      await sleep(round % 2 ? 250 : 900);
    }
  }));
  await toTop();
  await step('back and forth around the fold', () => scrolled('scroll-fold', resting, async () => {
    // To just past the fold, then to both sides of it, slowly enough for a busy machine.
    await swipeDp(middle, 710, middle, 270, 1200);
    for (let round = 0; round < 5; round++) {
      await swipeDp(middle, 420, middle, 560, 600);
      await swipeDp(middle, 580, middle, 420, 600);
    }
  }));
  await toTop();

  await step('the pill slides between the tabs', async () => {
    const { look } = resting;
    const order = ['Plans', 'Gym', 'Nutrition', 'Analytics', 'Today', 'Nutrition', 'Plans', 'Analytics', 'Gym', 'Today'];
    // The tabs' places change with the chosen one, so each is read while it is chosen.
    const centers = {};
    const first = inDp(tabIn(await phone.nodes(), 'Today'));
    centers.Today = first.x;
    const places = { Today: await tabPlaces() };
    for (const name of ['Plans', 'Gym', 'Nutrition', 'Analytics']) {
      await tap(isTab(name));
      await sleep(1500);
      places[name] = await tabPlaces();
      centers[name] = places[name][name];
    }
    await tap(isTab('Today'));
    await sleep(1500);
    const file = await record('tabs', async () => {
      let at = 'Today';
      for (const name of order) {
        await tapAt(places[at][name] * view.scale, (look.pillRow + 18) * view.scale);
        await sleep(1300);
        at = name;
      }
    });
    const rows = [];
    for await (const frame of frames(file)) rows.push({ index: frame.index, time: frame.time, ...(measurePill(frame, look) ?? { left: null, right: null }) });
    writeFileSync(join(OUT, 'tabs.json'), JSON.stringify({ look, centers, rows }));
    const broken = rows.filter((now) => now.left === null);
    if (broken.length) await stills(file, 'tabs', broken.slice(0, 4).map((now) => now.index));
    equal(broken.length, 0, 'frames without exactly one pill');
    // The journey as the tabs it rested on and the places in between.
    const near = (now) => Object.keys(centers).find((name) => Math.abs((now.left + now.right) / 2 - centers[name]) < 1.5);
    const visits = [{ name: near(rows[0]), between: [] }];
    for (const now of rows) {
      const name = near(now);
      const resting_ = visits.at(-1);
      if (name && name !== resting_.name && rows.slice(now.index, now.index + 3).every((later) => near(later) === name)) visits.push({ name, between: [] });
      else if (!name) resting_.between.push(now);
    }
    await stills(file, 'tabs_way', visits.slice(0, 6).filter(({ between }) => between.length).map(({ between }) => between[Math.floor(between.length / 2)].index));
    note(visits.map(({ name, between }) => `${name} (${between.length} on the way)`).join(' → '));
    equal(visits.map(({ name }) => name).join(' '), ['Today', ...order].join(' '), 'where the pill rested');
    const caught = visits.slice(0, -1).filter(({ between }) => between.length > 0).length;
    check(caught === order.length, `the pill is caught on its way in ${caught} of ${order.length} changes`);
    const pick = visits.slice(0, 5).flatMap(({ between }) => between.slice(0, 2)).map((now) => now.index);
    await stills(file, 'pill', pick);
  });

  await step('quick taps end on the last tab', async () => {
    for (const name of ['Plans', 'Analytics', 'Gym', 'Nutrition']) {
      const tab = tabIn(await phone.nodes(), name);
      await tapAt(tab.x, tab.y);
    }
    await sleep(1800);
    await pillOn('Nutrition');
  });
}
async function tabPlaces() {
  const screenNodes = await phone.nodes();
  return Object.fromEntries(TABS.map((name) => [name, inDp(tabIn(screenNodes, name)).x]));
}

// ---- How it looks ----

async function pictures(name, { scrub = false } = {}) {
  await toTop();
  await shot(`${name}_top`);
  if (scrub) {
    await tap(ghost);
    await sleep(900);
    await shot(`${name}_ghost`);
    const x = (index) => 22 + (index * (view.width - 94)) / 29;
    await finger('DOWN', x(12), 330);
    for (const index of [10, 8, 6]) await finger('MOVE', x(index), 330);
    await shot(`${name}_finger`, 900);
    await finger('UP', x(6), 330);
    await tap(ghost);
    await sleep(600);
    await finger('DOWN', view.width / 2, 700);
    for (let place = 1; place <= 12; place++) await finger('MOVE', view.width / 2, 700 - place * 11);
    await shot(`${name}_halfway`, 300);
    await finger('UP', view.width / 2, 568);
  }
  await toEnd();
  await shot(`${name}_end`);
}

const words = { note: 'A good day: everything before lunch.' };
async function colors() {
  await setScreen(780, 1688, 320);
  await signIn();
  for (const you of [true, false]) {
    for (const dark of [true, false]) {
      const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
      await step(name, async () => {
        await setLook({ dark, you });
        await begin('full', words);
        await pictures(name, { scrub: true });
      });
    }
  }
}

async function worlds() {
  await setScreen(780, 1688, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  const world = (name, of) => step(name, async () => { await begin(of, words); await pictures(name); });
  await world('no-goals_dark', 'empty');
  await world('first-day_dark', 'firstDay');
  await world('below-100_dark', 'below');
  await world('five-digits_dark', 'huge');
  await step('five digits over all time', async () => {
    await toTop();
    await tap('All time');
    await until('a five digit index', async () => (await headline()).number?.length === 6);
    await shot('five-digits-all-time_dark');
    await tap('90 days');
    await sleep(1500);
    await tap(ghost);
    await shot('five-digits-ghost_dark', 1200);
  });
  await step('text at 1.3', async () => {
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    await begin('full', words);
    await pictures('font-1.3_dark', { scrub: true });
    await setLook({ dark: false, you: true });
    await pictures('font-1.3_light');
  });
}

async function sizes() {
  await setScreen(780, 1688, 320);
  await signIn();
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await step(name, async () => {
      await setScreen(...size);
      await setLook({ dark: false, you: true });
      await begin('full', words);
      await pictures(`${name}_light`);
      await setLook({ dark: true, you: true });
      await pictures(`${name}_dark`, { scrub: name.startsWith('large') });
      await begin('huge');
      await pictures(`${name}_five-digits`);
    });
  }
  await step('small with text at 1.3', async () => {
    await setScreen(720, 1280, 320);
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    await begin('full', words);
    await pictures('small-360x640_font-1.3_dark');
  });
}

try {
  server.listen(9443, '127.0.0.1');
  await shell('settings put secure autofill_service null; cmd uimode night no; settings put system font_scale 1.0');
  await setWorld('full');
  await phone.startDriver();
  phone.installApp(process.env.APK);
  await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
  await { graph, page: pageAndBar, move, colors, worlds, sizes }[process.env.PART]();
} catch (error) {
  results.push({ name: 'the run itself', ok: false, notes: [error.message] });
  console.log(error.stack);
  await shot('failure').catch(() => {});
  console.log(await phone.outline().catch(() => ''));
} finally {
  server.close();
  server.closeAllConnections();
}
console.log(`\n==== ${process.env.PART}`);
for (const { name, ok, notes } of results) console.log([`${ok ? 'ok    ' : 'FAILED'} ${name}`, ...notes.map((line) => `         ${line}`)].join('\n'));
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
process.exit(results.every(({ ok }) => ok) ? 0 : 1);
