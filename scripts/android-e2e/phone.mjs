// Drives the app on the emulator: adb for input and state, and Appium's UiAutomator2 server (plain
// HTTP) for reading the screen, because `uiautomator dump` waits for animations to stop.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

export const APP = 'com.sanjaya.progressgraph.staging';
export const OUT = process.env.OUT ?? 'shots';
mkdirSync(OUT, { recursive: true });

const exec = promisify(execFile);
const BIG = { maxBuffer: 256 << 20 };
const ADB_TIMEOUT_MS = 30_000;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const adbTimeout = async (timeoutMs, ...args) =>
  (await exec('adb', args, { ...BIG, timeout: timeoutMs })).stdout;
export const adb = (...args) => adbTimeout(ADB_TIMEOUT_MS, ...args);
/** One shell line on the emulator. adb joins its arguments, so quote for the shell there. */
export const shell = (line) => adb('shell', line);
export const quoted = (text) => `'${String(text).replaceAll("'", "'\\''")}'`;
/** The same, as root; output only, an exit code is not an error. */
export const root = (line) => adb('shell', `su 0 sh -c ${quoted(line)} 2>&1 || true`);

const PORT = 6790;
let session = null;
async function http(method, path, body) {
  const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(`driver ${path}: ${JSON.stringify(answer.value).slice(0, 200)}`);
  return answer.value;
}

export async function startDriver() {
  const folder = join(dirname(createRequire(import.meta.url).resolve('appium-uiautomator2-server/package.json')), 'apks');
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.apk'))) await adbTimeout(90_000, 'install', '-r', '-g', join(folder, file));
  await connect();
}

async function openSession() {
  session = null;
  // Gone whenever adb on the phone starts anew.
  await adb('forward', `tcp:${PORT}`, `tcp:${PORT}`);
  spawn('adb', ['shell', 'am instrument -w -e disableAnalytics true io.appium.uiautomator2.server.test/androidx.test.runner.AndroidJUnitRunner'], { stdio: 'ignore' }).unref();
  for (let attempt = 0; attempt < 60; attempt++) {
    await sleep(1000);
    if (await http('GET', '/status').then(() => true, () => false)) break;
  }
  session = (await http('POST', '/session', { capabilities: { alwaysMatch: {}, firstMatch: [{}] } })).sessionId;
  await http('POST', `/session/${session}/appium/settings`, { settings: { waitForIdleTimeout: 0, waitForSelectorTimeout: 0, actionAcknowledgmentTimeout: 200, ignoreUnimportantViews: false } });
}

/** A driver that is just going down still answers that it is there, and then hangs up on the session. */
async function connect() {
  for (let left = 2; ; left--) {
    try {
      return await openSession();
    } catch (error) {
      if (!left) throw error;
      console.log(`driver: ${error.message}; once more`);
      await sleep(3000);
    }
  }
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (value) => value.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name) => (name[0] === '#'
  ? String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
  : ENTITIES[name] ?? whole));

/** Everything on screen, in drawing order. */
export async function nodes() {
  let xml;
  try {
    xml = await http('GET', `/session/${session}/source`);
  } catch {
    // The driver can die with a killed app; start it once more.
    await connect();
    xml = await http('GET', `/session/${session}/source`);
  }
  return [...xml.matchAll(/<([\w.$-]+)((?:\s+[\w:-]+="[^"]*")+)\s*\/?>/g)].flatMap(([, type, raw]) => {
    const at = Object.fromEntries([...raw.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, plain(value)]));
    const box = at.bounds?.match(/-?\d+/g)?.map(Number);
    if (!box || box[2] <= box[0] || box[3] <= box[1]) return [];
    return [{ type, text: at.text ?? '', desc: at['content-desc'] ?? '', id: at['resource-id'] ?? '', pkg: at.package ?? '', box, checked: at.checked === 'true', focused: at.focused === 'true', password: at.password === 'true', hint: at.hint ?? '', enabled: at.enabled !== 'false', clickable: at.clickable === 'true', x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2 }];
  });
}

const matches = (query) => (node) => (typeof query === 'function' ? query(node)
  : typeof query === 'string' ? node.text === query || node.desc === query : query.test(node.text) || query.test(node.desc));

export async function find(query, { timeout = 20_000, last = false, optional = false } = {}) {
  const until = Date.now() + timeout;
  for (;;) {
    const screen = await nodes();
    const found = screen.filter(matches(query));
    // The system's own apps stall while the emulator starts, and say so over ours.
    const stalled = screen.find(({ text }) => /isn't responding$/.test(text) && !text.startsWith('Progress Graph'));
    if (stalled) {
      console.log(stalled.text);
      const close = screen.find(({ text }) => text === 'Close app');
      if (close) await tapAt(close.x, close.y);
      await sleep(1_000);
      if (Date.now() < until) continue;
    }
    if (found.length) return last ? found.at(-1) : found[0];
    if (Date.now() > until) {
      if (optional) return null;
      throw new Error(`Not on the phone's screen: ${query}`);
    }
    await sleep(300);
  }
}
export const has = (query, timeout = 0) => find(query, { timeout, optional: true });

/** Past the walkthrough that somebody new is shown, which welcome.mjs is about. */
export async function pastWelcome() {
  await tap('Skip', { timeout: 60_000 });
  await tap('Go to Today');
  await gone('Go to Today');
}

export async function gone(query, timeout = 20_000) {
  const until = Date.now() + timeout;
  while ((await nodes()).some(matches(query))) {
    if (Date.now() > until) throw new Error(`Still on the phone's screen: ${query}`);
    await sleep(300);
  }
}

/** Waits until it stops moving. */
export async function settled(query, options) {
  let node = await find(query, options);
  for (let look = 0; look < 6; look++) {
    await sleep(150);
    const next = await find(query, options);
    if (String(next.box) === String(node.box)) return next;
    node = next;
  }
  return node;
}

export const tapAt = (x, y) => shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
export async function tap(query, options) {
  const node = await settled(query, options);
  await tapAt(node.x, node.y);
  return node;
}
export async function hold(query, options) {
  const { x, y } = await settled(query, options);
  await shell(`input swipe ${Math.round(x)} ${Math.round(y)} ${Math.round(x)} ${Math.round(y)} 700`);
}
export const key = (code) => shell(`input keyevent ${code}`);
export const back = () => key('KEYCODE_BACK');
const enter = (text) => shell(`input text ${quoted(text.replaceAll(' ', '%s'))}`);
const focused = async () => (await nodes()).find((node) => node.focused && node.type.endsWith('EditText'));
const written = (node) => (!node || node.text === node.hint ? '' : node.text);
const bare = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Types into the field that has the focus, and again if a busy emulator repeated or lost a key. */
export async function type(text, { over = false } = {}) {
  let start;
  for (let look = 0; look < 10 && !(start = await focused()); look++) await sleep(250);
  if (!start) throw new Error('No field has the focus');
  // `over`: what the field held is selected and goes away.
  const before = over || start?.password ? '' : written(start);
  await enter(text);
  for (let attempt = 0; attempt < 4; attempt++) {
    let now;
    for (let look = 0; look < 5; look++) {
      await sleep(250);
      now = await focused();
      if (!now) return;
      if (now.password ? now.text.length === text.length : bare(written(now)) === bare(before + text)) return;
    }
    console.log(`Typed wrongly, ${now.text.length} characters for ${before.length + text.length}; once more`);
    await shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(now.text.length + 2)}`);
    await enter(before + text);
  }
  throw new Error('The emulator does not type what it is given');
}
/** Taps the field that `at` finds once it stands still, so a moving screen is not tapped elsewhere. */
export async function focus(at) {
  let last = '';
  for (let look = 0; look < 40; look++) {
    const node = await at();
    if (node && String(node.box) === last) return tapAt(node.x, node.y);
    last = String(node?.box ?? '');
    await sleep(300);
  }
  throw new Error('The field does not come up');
}
export async function fill(query, text, options) {
  await tap(query, options);
  await sleep(400);
  await type(text);
}
export const swipe = (x1, y1, x2, y2, ms = 300) => shell(`input swipe ${x1} ${y1} ${x2} ${y2} ${ms}`);

let count = 0;
export async function shot(name, wait = 600) {
  await sleep(wait);
  const file = `${String(++count).padStart(2, '0')}_${name}.png`;
  const { stdout } = await exec('adb', ['exec-out', 'screencap', '-p'], { ...BIG, encoding: 'buffer', timeout: ADB_TIMEOUT_MS });
  writeFileSync(join(OUT, file), stdout);
  console.log('shot', file);
  return stdout.length;
}

/** What is on screen, for a failure report. Only for accounts made in this run. */
export async function outline() {
  return (await nodes()).filter(({ text, desc }) => text || desc).map(({ text, desc, box }) => `${box} ${text}${desc && desc !== text ? ` [${desc}]` : ''}`.slice(0, 160)).join('\n');
}

/** From the launcher's own intent, whatever the activity is called. */
export async function launch() {
  const activity = (await shell(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${APP}`)).trim().split('\n').pop();
  const answer = await shell(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${activity}`);
  if (!/Status: ok/.test(answer)) throw new Error(`The app did not open: ${answer.trim().replaceAll('\n', ' ').slice(0, 300)}`);
}
export const openLink = (url) => shell(`am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d ${quoted(url)} -p ${APP}`);
export const kill = () => shell(`am force-stop ${APP}`);
export const pid = async () => (await shell(`pidof ${APP} || true`)).trim();

/** Builds and turns on the keyboard of `keyboard/`, which puts a picture in the field when told to. Returns the way back. */
export async function useTestKeyboard() {
  const home = process.env.ANDROID_HOME;
  const newest = (folder) => join(home, folder, readdirSync(join(home, folder)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
  const tools = newest('build-tools');
  const jar = join(home, 'platforms', readdirSync(join(home, 'platforms')).filter((name) => /^android-\d+$/.test(name) && existsSync(join(home, 'platforms', name, 'android.jar'))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1), 'android.jar');
  const run = (line) => execFileSync('bash', ['-ec', line], { stdio: 'inherit', cwd: join(import.meta.dirname, 'keyboard'), env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, JAR: jar } });
  run(`rm -rf out && mkdir -p out/classes
aapt2 compile --dir res -o out/res.zip
aapt2 link -o out/raw.apk -I "$JAR" --manifest AndroidManifest.xml -A assets --min-sdk-version 33 --target-sdk-version 34 out/res.zip
javac -nowarn --release 11 -cp "$JAR" -d out/classes Keyboard.java
d8 --min-api 33 --lib "$JAR" --output out $(find out/classes -name '*.class')
(cd out && zip -q raw.apk classes.dex)
zipalign -f 4 out/raw.apk out/keyboard.apk
keytool -genkeypair -keystore out/key -storepass android -keypass android -alias key -dname CN=Test -keyalg RSA -validity 9999
apksigner sign --ks out/key --ks-pass pass:android out/keyboard.apk
adb uninstall e2e.keyboard >/dev/null 2>&1 || true
adb install out/keyboard.apk`);
  const before = (await shell('settings get secure default_input_method')).trim();
  // Android looks for new keyboards a moment after the install.
  for (let look = 0; look < 40 && !(await shell('ime list -a -s')).includes('e2e.keyboard/'); look++) {
    if (look === 39) throw new Error(`The test keyboard is not listed: ${(await shell('logcat -d | grep -iE "e2e.keyboard|InputMethod" | tail -n 8 || true')).slice(0, 900)}`);
    await sleep(500);
  }
  await shell('ime enable e2e.keyboard/.Keyboard && ime set e2e.keyboard/.Keyboard');
  return () => shell(`ime set ${before}; ime disable e2e.keyboard/.Keyboard`);
}
export const putPicture = (name, mime, link) =>
  shell(`am broadcast -a e2e.keyboard.SEND -p e2e.keyboard --es name ${name} --es mime ${mime}${link ? ` --es link ${link}` : ''}`);

/** All at once, as from the clipboard. `type` loses keys of a long text. */
export const putText = (text) => shell(`am broadcast -a e2e.keyboard.SEND -p e2e.keyboard --es text ${quoted(text)}`);

export function installApp(path) {
  execFileSync('adb', ['install', '-r', path], { stdio: 'inherit', timeout: 120_000 });
}
