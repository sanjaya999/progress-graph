// What every page's script is made of: reporting, the finger, the bottom bar, signing in, themes, and the
// run itself. A page's own script says what to press and calls `run`. What fails is reported with a
// picture and the rest goes on.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { measurePill, screen } from './film.mjs';
import * as phone from './phone.mjs';
import { server, setWorld, slow, user, writes } from './world.mjs';

const { APP, OUT, adb, find, has, kill, launch, openLink, shell, shot, sleep, tap } = phone;

// ---- Reporting ----

export const results = [];
export function check(ok, what) {
  if (!ok) throw new Error(what);
  console.log('   ok', what);
}
export const equal = (actual, expected, what) => check(actual === expected, `${what}: expected ${expected}, got ${actual}`);
export const note = (text) => { console.log('  ', text); results.at(-1)?.notes.push(text); };
export async function step(name, task) {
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
export const view = { width: 0, height: 0, scale: 0 };
export async function setScreen(width, height, density) {
  await shell(`wm size ${width}x${height}; wm density ${density}`);
  Object.assign(view, { scale: density / 160, width: width / (density / 160), height: height / (density / 160) });
  await sleep(1500);
}
export const swipeDp = (x1, y1, x2, y2, ms) => phone.swipe(...[x1, y1, x2, y2].map((dp) => Math.round(dp * view.scale)), ms);
export const finger = (action, x, y) => shell(`input motionevent ${action} ${Math.round(x * view.scale)} ${Math.round(y * view.scale)}`);
/** One stroke of a finger as a shell line. Every move is sent, also when the app is busy, unlike with
 * `input swipe`, which then sends only down and up: something no real finger does. */
export const stroke = (x1, y1, x2, y2, moves = 6) => {
  const at = (part) => `${Math.round((x1 + (x2 - x1) * part) * view.scale)} ${Math.round((y1 + (y2 - y1) * part) * view.scale)}`;
  return [`DOWN ${at(0)}`, ...Array.from({ length: moves }, (_, index) => `MOVE ${at((index + 1) / moves)}`), `UP ${at(1)}`].map((event) => `input motionevent ${event}`).join('; ');
};
export const inDp = (node) => ({ left: node.box[0] / view.scale, top: node.box[1] / view.scale, right: node.box[2] / view.scale, bottom: node.box[3] / view.scale, x: node.x / view.scale, y: node.y / view.scale });

export const connect = () => adb('reverse', 'tcp:9443', 'tcp:9443');
export async function disconnect() {
  await adb('reverse', '--remove', 'tcp:9443');
  // The tunnel keeps the connections it already has.
  server.closeAllConnections();
}

/** The bar of somebody who has Gym and Nutrition and never changed it. */
export const TABS = ['Today', 'Plans', 'Gym', 'Nutrition', 'All'];
export const tabIn = (screenNodes, name) => screenNodes.filter((node) => node.desc === name && node.clickable && node.y > (view.height - 110) * view.scale).at(-1);
export const isTab = (name) => (node) => node.desc === name && node.clickable && node.y > (view.height - 110) * view.scale;
/** The top edge of the bar; its tabs stand 6 dp inside. */
export const barTop = async () => inDp(await find(isTab('Plans'))).top - 6;
/** From a tab's top to a line through its pill, above the icon. */
export const PILL_ROW = 8.5;

/** A tile on All, by its name and whatever it says. */
export const isTile = (name) => (node) => node.clickable && (node.desc === name || node.desc.startsWith(`${name}, `)) && !isTab(name)(node);
/** All, where it was left. */
export async function openAll() {
  await tap(isTab('All'));
  await find(/^(Body|Progress|People|Private|Help|More)$/);
  await sleep(400);
}
/** A page by its tile on All, as somebody gets there who does not have it in the bar. */
export async function openTile(name) {
  await openAll();
  await reveal(isTile(name), { top: 70 });
  await tap(isTile(name));
}
/** Puts these in the bar, in this order, and nothing else. A name is the one on the tile. */
export async function editBar(names, whileEditing) {
  const floor = view.height - 128;
  await openAll();
  await reveal('Edit bar', { top: 40 });
  await tap('Edit bar');
  await find('Choose 2 for the bar below');
  const held = (node) => /^Take .+ out of the bar$/.test(node.desc) && inDp(node).y > floor;
  for (let left = 3; left && (await has(held, 600)); left--) { await tap(held); await sleep(500); }
  for (const name of names) {
    await reveal(`Put ${name} in the bar`, { top: 60, bottom: floor });
    await tap(`Put ${name} in the bar`);
    await find(`Take ${name} out of the bar`);
  }
  await whileEditing?.();
  await reveal('Done', { top: 40, bottom: floor });
  await tap('Done');
  await find(isTab('Plans'));
  await sleep(900);
}

export async function restart() {
  await kill();
  await launch();
  await find(isTab('Today'), { timeout: 60_000 });
  await find(/^[\d,]+$|^—$/, { timeout: 30_000 });
  await sleep(800);
}
/** The app opened on a world. */
export async function open(world, notes) {
  await kill();
  await setWorld(world, notes);
  const answered = writes.length > 0;
  writes.length = 0;
  await restart();
  // The list keeps the order it opened with, here from the last world's answers, until it opens again.
  if (answered) await restart();
}
export async function page(path, landmark) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await openLink(`progressgraph-staging:///${path}`);
    if (await has(landmark, 10_000)) break;
    console.log(`The link to /${path} was lost; once more`);
  }
  await find(landmark);
  await sleep(700);
}

export async function until(what, test, timeout = 12_000) {
  for (const end = Date.now() + timeout; ;) {
    const found = await test();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Never came: ${what}`);
    await sleep(200);
  }
}
/** Scrolls until it stands between the folded ribbon and the bar. */
export async function reveal(query, { top = 130, bottom } = {}) {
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
/** Scrolls up by no more than it takes to lift something clear of the bar. Returns by how much, for `lower`. */
export async function lift(query) {
  const floor = (await barTop()) - 10;
  let total = 0;
  for (let look = 0; look < 12; look++) {
    const node = await has(query, look ? 400 : 1500);
    // What the bar or the edge cuts off is reported smaller than it is, so a little more than it asks for.
    const missing = node ? inDp(node).bottom - floor : 140;
    if (node && missing <= 0) { await phone.settled(query); return total; }
    const by = Math.min(240, missing + 30);
    await swipeDp(view.width / 2, 620, view.width / 2, 620 - by, 500);
    total += by;
    await sleep(500);
  }
  throw new Error(`Not on this page: ${query}`);
}
export async function lower(total) {
  if (!total) return;
  await swipeDp(view.width / 2, 300, view.width / 2, Math.min(300 + total, view.height - 60), 300);
  await sleep(700);
}
export async function toTop() {
  for (let look = 0; look < 6; look++) await swipeDp(view.width / 2, view.height * 0.4, view.width / 2, view.height * 0.8, 300);
  await sleep(900);
}
export async function toEnd() {
  for (let look = 0; look < 7; look++) await swipeDp(view.width / 2, view.height * 0.75, view.width / 2, view.height * 0.3, 300);
  await sleep(1200);
  if (await keyboard()) throw new Error('Scrolling opened the keyboard');
}

export async function signIn() {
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
export const setLook = (look) => chooseLook(look).catch(async (error) => {
  // Only prepares the pictures: a busy phone that scrolled on gets one more try.
  console.log(`${error.message}; once more`);
  await restart();
  await chooseLook(look);
});
async function chooseLook({ dark, you }) {
  await page('profile', 'Sign in on a computer');
  for (const [name, on] of [['Dark mode', dark], ['Material You', you]]) {
    const toggle = (node) => node.desc === name && node.type.endsWith('Switch');
    await reveal(toggle, { top: 90, bottom: view.height - 40 });
    // The page may still be moving.
    const node = await phone.settled(toggle);
    if (node.checked !== on) {
      await tap(toggle);
      await until(`${name} ${on ? 'on' : 'off'}`, async () => (await find(toggle)).checked === on);
    }
  }
  await phone.back();
  await restart();
}

export async function keyboard() {
  const text = await shell('dumpsys window | grep -iE "InsetsSource.*(ime|type=ITYPE_IME)" | head -n 4');
  const frame = text.split('\n').filter((line) => /visible=true/.test(line)).map((line) => line.match(/frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)?.slice(1).map(Number)).find((box) => box && box[3] > box[1]);
  return frame ? frame[1] / view.scale : null;
}

/** The pill against the tab it should stand on, measured on the screen's own pixels. */
export async function pillOn(name) {
  const tab = inDp(tabIn(await phone.nodes(), name));
  const shown = await screen();
  const pillRow = tab.top + PILL_ROW;
  const primary = [...shown.at(Math.round(tab.x * view.scale), Math.round(pillRow * view.scale))];
  const pill = measurePill(shown, { scale: view.scale, pillRow, primary });
  check(pill, `the bar has one pill, at ${name}`);
  const off = Math.abs((pill.left + pill.right) / 2 - tab.x);
  check(off < 2 && pill.right - pill.left < tab.right - tab.left, `the pill stands on ${name}, ${off.toFixed(1)} dp from its middle`);
}

/** Runs one part of a page's script on a fresh phone, writes what happened and ends with it. */
export async function run(parts) {
  try {
    server.listen(9443, '127.0.0.1');
    await shell('settings put secure autofill_service null; cmd uimode night no; settings put system font_scale 1.0; logcat -G 8M; logcat -b all -c');
    await setWorld('full');
    await phone.startDriver();
    phone.installApp(process.env.APK);
    await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
    await parts[process.env.PART]();
  } catch (error) {
    results.push({ name: 'the run itself', ok: false, notes: [error.message] });
    console.log(error.stack);
    await shot('failure').catch(() => {});
    console.log(await phone.outline().catch(() => ''));
  }
  await step('no crash in the log', async () => {
    const crashes = (await shell(`logcat -d -b crash | grep -A 14 "Process: ${APP}" | head -n 40 || true`)).trim();
    const errors = (await shell('logcat -d -v brief | grep "^E/ReactNativeJS" | head -n 10 || true')).trim();
    if (errors) note(`errors in JavaScript: ${errors.slice(0, 900)}`);
    check(!crashes, `nothing crashed${crashes ? `: ${crashes.slice(0, 900)}` : ''}`);
  });
  server.close();
  server.closeAllConnections();
  console.log(`\n==== ${process.env.PART}`);
  for (const { name, ok, notes } of results) console.log([`${ok ? 'ok    ' : 'FAILED'} ${name}`, ...notes.map((line) => `         ${line}`)].join('\n'));
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  process.exit(results.every(({ ok }) => ok) ? 0 : 1);
}
