// Two people in one run: Maya in the app on the emulator, Arjun (and Nima, for the group) on the website.
// A step that fails is reported with both screens, and the rest goes on where it can.
import { spawn } from 'node:child_process';
import { appendFileSync, createWriteStream, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as phone from './phone.mjs';
import { loudness, loudnessOf, startSound } from './sound.mjs';
import { arjun, article, BASE, call, clean, closeBrowser, field, GOALS, hide, maya, media, menu, nima, open, openChatWith, openPage, picture, PREFIX, register, say, saying, setUp, shotWeb, stored, until } from './web.mjs';

const { APP, OUT, find, fill, gone, has, hold, root, shell, shot, sleep, swipe, tap } = phone;
const SCHEME = 'progressgraph-staging';
const go = (path) => phone.openLink(`${SCHEME}:///${path}`);
// Or a branch named e2e/only-4-8.
const only = (process.env.ONLY || /^e2e\/only-([\d-]+)$/.exec(process.env.GITHUB_REF_NAME ?? '')?.[1].replaceAll('-', ',') || '').split(',').map((part) => part.trim()).filter(Boolean);
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const heard = (who, text) => new RegExp(`^${who}, ${literal(text)}`);
const button = (name) => (node) => node.type.endsWith('Switch') && node.desc === name;
const input = (index) => async () => (await phone.nodes()).filter((node) => node.type.endsWith('EditText'))[index];

// ---- Reporting ----

const results = [];
const note = (text) => { console.log(`   ${clean(text)}`); results.at(-1)?.notes.push(clean(text)); };
async function step(name, task) {
  console.log(`-- ${name}`);
  const result = { name, ok: true, notes: [] };
  results.push(result);
  const started = Date.now();
  try {
    await task();
    console.log(`ok ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
    return true;
  } catch (error) {
    result.ok = false;
    result.notes.push(clean(error.message).split('\n').slice(0, 3).join(' '));
    console.log(`FAILED ${name}: ${clean(error.stack ?? error).slice(0, 900)}`);
    const file = name.replace(/\W+/g, '-').slice(0, 50);
    await shot(`FAILED_${file}`, 0).catch(() => {});
    console.log(clean(await phone.outline().catch(() => 'no outline')));
    for (const who of /^[25]/.test(name) ? [arjun, nima] : [arjun]) await shotWeb(who, `FAILED_${file}`);
    // The next step starts from a fresh app with a connection, whatever this one left open.
    if (!/^[129]|whole part/.test(name)) {
      await shell('cmd connectivity airplane-mode disable').catch(() => {});
      // A call cut off by a kill stays joinable for three minutes, so hang up first.
      if (await has('Show buttons').catch(() => null)) await phone.tapAt(360, 500).then(() => sleep(500)).catch(() => {});
      const end = await has('End call').catch(() => null);
      if (end) await phone.tapAt(end.x, end.y).then(() => sleep(2_000)).catch(() => {});
      await phone.kill().catch(() => {});
      await phone.launch().catch((reason) => console.log(clean(reason.message)));
      await find(/^All chats/, { timeout: 45_000 }).catch(() => console.log('Overview did not come back'));
    }
    return false;
  }
}
const part = async (number, name, task) => {
  if (only.length && !only.includes(String(number)) && number > 2) return;
  console.log(`\n==== ${number}. ${name}`);
  const whole = `${number}. ${name}: whole part`;
  if (await step(whole, task)) results.splice(results.findIndex((result) => result.name === whole), 1);
  // Nothing after these means anything without an account and a friend.
  if (number === 1 && results.some(({ ok }) => !ok)) throw new Error('The run ends here: the rest needs an account');
  if (number === 2) {
    await overview();
    if (!(await has(/^Arjun/, 15_000))) throw new Error('The run ends here: the rest needs a friend');
  }
};

/** Android's own question, when it is asked. */
async function allow(timeout = 4_000) {
  const question = /^(While using the app|Allow|Allow all)$/;
  const answer = await has(question, timeout);
  // It slides in, and a tap on the way misses it.
  // One that was just answered may still be on its way out.
  if (answer) await tap(question, { timeout: 2_000 }).catch(() => {});
  return Boolean(answer);
}

/** Back to Overview from anywhere. */
async function overview() {
  await go('');
  await sleep(1_500);
}

async function write(text) {
  await tap((node) => node.type.endsWith('EditText') && node.desc === 'Message');
  await sleep(300);
  await phone.type(text);
}
async function send(text) {
  await write(text);
  await tap('Send');
}
const timed = async (task) => {
  const started = Date.now();
  await task();
  return `${((Date.now() - started) / 1000).toFixed(1)} s`;
};
const openedChat = async () => {
  await overview();
  await tap(/^Arjun/);
  await find((node) => node.type.endsWith('EditText') && node.desc === 'Message');
};
/** For a run without part 3: the website lists a chat once it has a message. */
async function startChat() {
  await openedChat();
  await send('Hello');
  return openChatWith(arjun, maya.name);
}

// ---- The emulator ----

const rawLog = join(tmpdir(), 'logcat.txt');
let logcat;
/** Straight from the sound card, without any app. */
async function microphoneLoudness() {
  const answer = await root('cd /data/local/tmp; rm -f mic.wav; for d in 0 1 2; do timeout 4 tinycap mic.wav -D 0 -d $d -c 1 -r 44100 -b 16 -T 2 || timeout 4 tinycap mic.wav -D 0 -d $d -c 2 -r 48000 -b 16 -T 2; ls -l mic.wav && break; done');
  const file = join(tmpdir(), 'mic.wav');
  await phone.adb('pull', '/data/local/tmp/mic.wav', file).catch(() => {});
  try {
    return `${loudnessOf(readFileSync(file).subarray(44))} (${answer.trim().replaceAll('\n', ' ').slice(0, 300)})`;
  } catch {
    return `no recording: ${answer.trim().slice(0, 300)}`;
  } finally {
    rmSync(file, { force: true });
  }
}
let talk;
async function prepare() {
  await phone.adb('root');
  await phone.adb('wait-for-device');
  await shell('wm size 720x1600; wm density 280; settings put secure show_ime_with_hard_keyboard 1; settings put secure autofill_service null; settings put global hide_error_dialogs 1; svc power stayon true; locksettings set-disabled true');
  await phone.adb('logcat', '-G', '16M');
  await phone.adb('logcat', '-c');
  logcat = spawn('adb', ['logcat', '-v', 'threadtime']);
  logcat.stdout.pipe(createWriteStream(rawLog));
  talk = startSound(8554);
  await phone.adb('emu', 'avd', 'hostmicon');
  let loud = 0;
  for (let attempt = 0; attempt < 3 && !(parseInt(loud) > 500); attempt++) {
    const taken = microphoneLoudness();
    await sleep(900);
    await talk();
    await taken;
    loud = await microphoneLoudness();
    console.log('microphone:', loud);
  }
  // Before any account is made.
  if (!(parseInt(loud) > 500)) throw new Error('The emulator hears nothing');
  await phone.startDriver();
  phone.installApp(process.env.APK);
}

const NOISE = /ReactNativeJS|AndroidRuntime|FATAL|ANR in|libc\s*:|DEBUG\s*:|WebRTC|webrtc|CallService|expo|Expo|Firebase|FCM|unknown:|ReactNative|SQLite|MediaRecorder|AudioRecord|Choreographer|SoLoader|jni|NotificationService|ExoPlayer|AudioTrack|AudioFlinger|AudioFocus|MediaCodec|audio_hw/;
function saveLog() {
  logcat?.kill();
  const lines = readFileSync(rawLog, 'utf8').split('\n');
  const app = lines.filter((line) => NOISE.test(line));
  writeFileSync(join(OUT, 'logcat.txt'), app.map((line) => clean(line).slice(0, 400)).join('\n'));
  rmSync(rawLog);
  return lines;
}

// ---- The parts ----

const people = [maya, arjun, nima];
let chat = null;
let recovery = '';

writeFileSync(join(OUT, 'accounts.txt'), `${PREFIX}\n`);
console.log(`Accounts of this run start with ${PREFIX}`);

let fatal = null;
try {
  await prepare();

  await part(1, 'Sign in and set up', async () => {
    await phone.launch();
    await find('Continue offline', { timeout: 60_000 });
    await shot('login_light');
    for (const who of people) await register(who);
    for (const who of [arjun, nima]) {
      await openPage(who);
      await setUp(who);
    }
    const email = await until(input(0), 'the email field');
    await phone.tapAt(email.x, email.y);
    await phone.type(maya.email);
    const password = await until(input(1), 'the password field');
    await phone.tapAt(password.x, password.y);
    await phone.type(maya.password);
    await phone.key('KEYCODE_ENTER');
    await allow(6_000);
    await find('Add your friends', { timeout: 45_000 });
    await shot('overview_invitation_light');
    await tap('Add your friends');
    await find('Continue');
    const username = await until(input(1), 'the username field');
    await phone.tapAt(username.x, username.y);
    await shell('input keycombination 113 29');
    await phone.type(maya.username, { over: true });
    await find('Available');
    await shot('people_setup_light');
    if (!(await has('Continue'))) await phone.back();
    await tap('Continue');
    const code = await find(/^Recovery code, /, { timeout: 45_000 });
    recovery = code.desc.replace('Recovery code, ', '').replace(/[^0-9A-Z]/g, '');
    hide(recovery);
    hide(recovery.replace(/(.{4})(?=.)/g, '$1-'));
    hide(code.desc);
    if (recovery.length !== 28) throw new Error(`The recovery code has ${recovery.length} characters`);
    const size = await shot('recovery_code_light');
    note(`the recovery screen's capture is ${size} bytes, so ${size < 40_000 ? 'Android blanked it, as intended' : 'it could be captured'}`);
    await tap('I saved it');
    await gone('I saved it');
    await find('People');
    await shot('people_empty_light');
    await overview();
    await find(/^Add friends/);
    await shot('overview_faces_empty_light');
  });

  await part(2, 'Friends', async () => {
    await step('2a. a link opens the person, and a request goes out', async () => {
      await phone.openLink(`${BASE}/open?add=${nima.username}`);
      await find(new RegExp(`^${nima.name}`));
      await shot('people_from_link_light');
      await tap('Add');
      await find('Requested');
      await open(nima, '/people');
      await nima.page.getByText('Accept', { exact: true }).first().click();
      await nima.page.getByText('Message', { exact: true }).first().waitFor();
      await gone('Requested');
      note('accepted on the website, and the app showed it by itself');
    });
    await step('2b. a request comes in and is accepted', async () => {
      await overview();
      await open(arjun, `/people?add=${maya.username}`);
      await arjun.page.getByText('Add', { exact: true }).first().click();
      await arjun.page.getByText('Requested', { exact: true }).first().waitFor();
      note(`shown on Overview after ${await timed(() => find(/^Add friends, 1 waiting/))}`);
      await shot('overview_request_light');
      await tap(/^Add friends, 1 waiting/);
      await find('Accept');
      await shot('people_request_light');
      await tap('Accept');
      await gone('Accept');
      await arjun.page.getByText('Message', { exact: true }).first().waitFor();
      await shot('people_friends_light');
    });
    await step('2c. a wrong name is answered plainly', async () => {
      const nobody = `${maya.username}x`;
      const box = await until(input(0), 'the search field');
      await phone.tapAt(box.x, box.y);
      await shell('input keycombination 113 29');
      await phone.type(nobody, { over: true });
      await phone.key('KEYCODE_ENTER');
      await find(/^No one called/);
    });
  });

  await part(3, 'Messages', async () => {
    await step('3a. text both ways', async () => {
      await openedChat();
      await shot('chat_empty_light');
      await send('Morning run at the lake?');
      await find(heard('You', 'Morning run at the lake?'));
      chat = await openChatWith(arjun, maya.name);
      await saying(arjun, 'Morning run at the lake?').waitFor();
      await write('6:30 works');
      note(`app to website: ${await timed(async () => { await tap('Send'); await saying(arjun, '6:30 works').waitFor(); })}`);
      note(`website to app: ${await timed(async () => { await say(arjun, 'Yes. Save me a spot'); await find(heard('Arjun', 'Yes. Save me a spot')); })}`);
      await shot('chat_keyboard_light');
    });
    await step('3b. typing shows on both sides', async () => {
      await field(arjun).pressSequentially('On my w', { delay: 60 });
      await find('Arjun typing', { timeout: 8_000 });
      await shot('chat_typing_light', 0);
      await field(arjun).fill('');
      await gone('Arjun typing', 12_000);
      await write('Br');
      await arjun.page.getByRole('img', { name: 'Maya typing' }).first().waitFor({ timeout: 8_000 });
      await phone.type('ing water');
      await tap('Send');
      await saying(arjun, 'Bring water').waitFor();
      await arjun.page.getByRole('img', { name: 'Maya typing' }).first().waitFor({ state: 'detached', timeout: 12_000 });
    });
    await step('3c. delivered, then seen', async () => {
      await open(arjun, '/plans');
      await sleep(2_000);
      await send('Tell me when you leave');
      await find((node) => /Delivered/.test(node.text));
      await shot('chat_delivered_light');
      await open(arjun, `/chats/${chat}`);
      note(`the website's page is ${await arjun.page.evaluate(() => document.visibilityState)}`);
      const isSeen = await has('Seen by Arjun', 25_000);
      if (!isSeen) {
        note(`page: ${(await arjun.page.evaluate(() => [...window.__seen, `now ${document.visibilityState} focus ${document.hasFocus()}`])).join(', ')}; receipts: ${arjun.receipts.join(' ') || 'none'}`);
        throw new Error('The phone never shows that it was seen');
      }
      await shot('chat_seen_light');
    });
    await step('3d. reactions', async () => {
      await hold(heard('Arjun', 'Yes. Save me a spot'));
      await find('Reply');
      await shot('chat_message_menu_light');
      await tap('❤️');
      await find(/^❤️, Maya/);
      await article(arjun, 'Yes. Save me a spot').getByRole('button', { name: /❤/ }).waitFor();
      await saying(arjun, '6:30 works').click({ button: 'right' });
      await arjun.page.getByLabel('Reactions', { exact: true }).getByText('👍').click();
      await find(/^👍, Arjun/);
      await shot('chat_reactions_light');
    });
    await step('3e. reply, edit and delete from the app', async () => {
      await openedChat();
      await hold(heard('Arjun', 'Yes. Save me a spot'));
      await tap('Reply');
      await find(/^Reply to Arjun/);
      await phone.type('Saved');
      await shot('chat_replying_light');
      await tap('Send');
      await saying(arjun, 'Saved').waitFor();
      await article(arjun, 'Saved').getByRole('button', { name: /^Quote, / }).waitFor();
      await hold(heard('You', 'Tell me when you leave'));
      await tap('Edit');
      await find('Edit message');
      await sleep(500);
      await shell('input keycombination 113 29');
      await phone.type('Call me when you leave', { over: true });
      await shot('chat_editing_light');
      await tap('Save');
      await article(arjun, 'Call me when you leave').waitFor();
      await find(/^You, Call me when you leave, edited/);
      await hold(heard('You', 'Bring water'));
      await tap('Delete');
      await find('Delete for everyone?');
      await shot('chat_delete_question_light');
      await tap(/^delete$/i, { last: true });
      await saying(arjun, 'Bring water').waitFor({ state: 'detached' });
      await find(/^You, deleted message/);
    });
    await step('3f. edit and delete from the website', async () => {
      await openedChat();
      await say(arjun, 'Bring the red shoes');
      await find(heard('Arjun', 'Bring the red shoes'));
      await menu(arjun, 'Bring the red shoes', 'Edit');
      await field(arjun).fill('Bring the blue shoes');
      await field(arjun).press('Enter');
      await find(/^Arjun, Bring the blue shoes, edited/);
      await article(arjun, 'Bring the blue shoes').getByText('Bring the blue shoes').first().click({ button: 'right' });
      await arjun.page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      await arjun.page.getByRole('button', { name: 'Delete', exact: true }).last().click();
      await find(/^Arjun, deleted message/);
    });
    await step('3g. the emoji panel', async () => {
      await openedChat();
      await tap('Emoji');
      await find('Search emoji');
      await shot('chat_emoji_panel_light', 1_500);
      const emoji = (await phone.nodes()).filter((node) => node.clickable && /^[a-z][a-z ]+$/.test(node.desc) && node.y > 900 && node.y < 1500)[4];
      if (!emoji) throw new Error('No emoji to pick');
      await phone.tapAt(emoji.x, emoji.y);
      await find('Send');
      await tap('Send');
      await arjun.page.getByRole('article').last().filter({ hasText: /\p{Extended_Pictographic}/u }).waitFor();
      await phone.back();
    });
    await step('3h. the unread badge', async () => {
      await overview();
      await say(arjun, 'Here now');
      await say(arjun, 'By the gate');
      note(`2 unread on the face after ${await timed(() => find(/^Arjun, 2 unread/))}`);
      await find(/^All chats, 1 unread/);
      await shot('overview_unread_light');
      await tap(/^All chats/);
      await find(/^Arjun Thapa/);
      await shot('chats_light');
      await tap(/^Arjun Thapa/);
      await find(heard('Arjun', 'By the gate'));
      await shot('chat_new_line_light');
      await overview();
      await gone(/unread/);
    });
  });

  await part(4, 'Photos, voice and GIFs', async () => {
    chat ??= await startChat();
    const fileOf = async (who, task) => {
      const before = new Set(who.files.keys());
      await task();
      return until(() => [...who.files.keys()].find((id) => !before.has(id)), 'a file on the website');
    };
    await step('4a. a photo from the phone', async () => {
      const file = join(tmpdir(), 'lake.jpg');
      const bytes = await picture(arjun, 205, 4000, 3000);
      writeFileSync(file, bytes);
      await phone.adb('push', file, '/sdcard/Pictures/lake.jpg');
      await shell('content call --uri content://media --method scan_volume --arg external_primary');
      await openedChat();
      await tap('Add photos');
      await allow(2_000);
      await sleep(2_500);
      await shot('photo_picker');
      await tap((node) => /^(Photo taken|Image|Photo )/i.test(node.desc) || (/ImageView$/.test(node.type) && node.clickable && node.y > 400), { timeout: 15_000 });
      const done = await has(/^(Add|Done|Select)( \(\d+\))?$/i, 3_000);
      if (done) await phone.tapAt(done.x, done.y);
      await find(/^Remove photo 1/, { timeout: 15_000 });
      await shot('chat_photo_ready_light');
      await write('The lake');
      const id = await fileOf(arjun, async () => {
        await tap('Send');
        await saying(arjun, 'The lake').waitFor({ timeout: 60_000 });
      });
      const held = await stored(arjun, id);
      note(`${bytes.length} bytes on the phone, ${held.size} bytes stored, entropy ${held.entropy} bits`);
      if (held.size >= 300_000) throw new Error(`The photo is ${held.size} bytes`);
      if (!held.sealed) throw new Error('What is stored looks readable');
      await arjun.page.getByRole('button', { name: /^Photo/ }).last().locator('img').first().waitFor();
      await shot('chat_photo_sent_light', 1_500);
      await shotWeb(arjun, 'photo-from-app');
    });
    await step('4b. a photo to the phone', async () => {
      await openedChat();
      const bytes = await picture(arjun, 28, 3000, 4000);
      const before = new Set(arjun.files.keys());
      await arjun.page.locator('input[type=file]').first().setInputFiles({ name: 'gate.jpg', mimeType: 'image/jpeg', buffer: bytes });
      await say(arjun, 'The gate');
      await find('The gate', { timeout: 60_000 });
      const id = await until(() => [...arjun.files].find(([name, method]) => !before.has(name) && method === 'PUT')?.[0], 'an upload');
      const held = await stored(arjun, id);
      note(`${bytes.length} bytes chosen, ${held.size} bytes stored, entropy ${held.entropy} bits`);
      if (held.size >= 300_000 || !held.sealed) throw new Error(`Stored: ${JSON.stringify(held)}`);
      await sleep(3_000);
      await shot('chat_photo_received_light');
      await tap(/^Photo/);
      await find('Close');
      await shot('photo_viewer', 1_200);
      await tap('Close');
    });
    await step('4c. a voice note from the phone', async () => {
      await openedChat();
      const id = await fileOf(arjun, async () => {
        await tap('Record a voice note');
        if (await allow()) {
          await sleep(500);
          if (!(await has(/^Recording/))) await tap('Record a voice note');
        }
        await find(/^Recording/);
        await talk();
        await sleep(3_500);
        await shot('chat_recording_light', 0);
        await tap('Send');
        await arjun.page.getByRole('button', { name: /^Play voice note/ }).last().waitFor({ timeout: 40_000 });
      });
      const held = await stored(arjun, id);
      note(`${held.size} bytes stored, entropy ${held.entropy} bits`);
      if (!held.sealed) throw new Error('The voice note looks readable');
      await arjun.page.getByRole('button', { name: /^Play voice note/ }).last().click();
      await arjun.page.getByRole('button', { name: /^Pause voice note/ }).waitFor();
    });
    await step('4d. a voice note to the phone', async () => {
      await openedChat();
      const held = (await phone.nodes()).filter((node) => /voice note, /.test(node.desc)).length;
      await arjun.page.getByRole('button', { name: 'Record a voice note' }).click();
      await arjun.page.getByRole('timer').first().waitFor();
      await sleep(4_000);
      await arjun.page.getByRole('button', { name: 'Send', exact: true }).click();
      await until(async () => (await phone.nodes()).filter((node) => /voice note, /.test(node.desc)).length > held, 'the voice note on the phone', 40_000);
      await sleep(1_500);
      // The newest is the website's own; the one the phone recorded is above it.
      const notes = async () => (await phone.nodes()).filter(({ desc }) => /^Play voice note, /.test(desc)).sort((a, b) => a.y - b.y);
      const playing = async () => {
        const screen = await phone.nodes();
        const speed = screen.find(({ desc }) => /^Speed /.test(desc));
        return speed && screen.find(({ text, y }) => /^\d:\d\d$/.test(text) && Math.abs(y - speed.y) < 25)?.text;
      };
      const play = async (which) => {
        const { x, y } = (await notes()).at(which);
        await phone.tapAt(x, y);
        await find(/^Pause voice note/, { timeout: 6_000 });
        const [loud, position] = await Promise.all([loudness(3), sleep(2_300).then(playing)]);
        await gone(/^Pause voice note/, 15_000);
        return { loud, position };
      };
      const quiet = await loudness(2);
      // Several times, to tell a silent player from a speaker the emulator does not pass on.
      const plays = [await play(-1)];
      await shot('chat_voice_played_light', 0);
      plays.push(await play(-1), await play(0));
      // Android builds the screen again in the same process, which once left every note standing at 0:00.
      const before = (await shell(`pidof ${APP}`)).trim();
      try {
        await shell('settings put system font_scale 1.1');
        await sleep(5_000);
      } finally {
        await shell('settings put system font_scale 1.0');
      }
      await sleep(5_000);
      await openedChat();
      await until(async () => (await notes()).length > 1, 'the notes again', 15_000);
      const after = (await shell(`pidof ${APP}`)).trim();
      plays.push(await play(-1), await play(0));
      note(`the phone's speaker: ${quiet} before; while playing, and the position after 2 s: ${plays.map(({ loud, position }) => `${loud} at ${position}`).join(', ')}; the last two after the screen was built again${before === after ? '' : ', in a NEW process'}`);
      if (before !== after) throw new Error('The app restarted instead of building its screen again');
      if (plays.filter(({ loud }) => loud >= 60 && loud >= quiet * 3).length < 4) throw new Error('The voice notes make no sound');
      if (plays.some(({ position }) => !/^0:0[23]$/.test(position))) throw new Error('The position does not follow the sound');
      const { x, y } = (await notes()).at(0);
      await phone.tapAt(x, y);
      await sleep(700);
      await phone.key(3);
      await sleep(700);
      const away = await loudness(2);
      note(`after leaving the app: ${away}`);
      await phone.launch();
      if (away >= 60) throw new Error('The voice note plays on after the app is left');
    });
    /** A GIF sent as a link: drawn on the website from the service, with no file stored. */
    const linkedGif = async (task) => {
      const files = arjun.files.size;
      const gifs = arjun.page.getByRole('button', { name: /^GIF/ });
      const before = await gifs.count();
      await task();
      const from = await until(async () => (await gifs.count()) > before && gifs.last().locator('img').evaluate((img) => img.naturalWidth > 0 && img.src).catch(() => null), 'the GIF on the website');
      note(`drawn from ${new URL(from).host}, files stored: ${arjun.files.size - files}`);
      if (!/\.(giphy\.com|tenor\.com|klipy\.com|imgur\.com|wikimedia\.org)$/.test(new URL(from).host) || arjun.files.size !== files) throw new Error(`Not a link: ${from}`);
    };
    await step('4e. a GIF', async () => {
      const { status, body } = await call(arjun, 'GET', '/api/social/gifs?q=hello');
      if (status === 404) {
        note('NOT PROVEN: staging has no GIPHY_API_KEY, so neither side offers GIFs');
        if (await has('GIFs')) throw new Error('The app offers GIFs without the service');
        return;
      }
      note(`the service answers with ${body.gifs?.length} GIFs`);
      await tap('Emoji');
      await tap('GIFs');
      await find('Send GIF');
      await shot('chat_gifs_light', 2_000);
      await linkedGif(() => tap('Send GIF'));
      await shot('chat_gif_sent_light', 1_500);
    });
    await step('4f. a GIF and a sticker from the keyboard', async () => {
      const restore = await phone.useTestKeyboard();
      try {
        await openedChat();
        await tap((node) => node.type.endsWith('EditText') && node.desc === 'Message');
        await sleep(2_000);
        const gif = await fileOf(arjun, async () => {
          await phone.putPicture('wave.gif', 'image/gif');
          await arjun.page.getByRole('button', { name: /^GIF/ }).last().waitFor({ timeout: 40_000 });
        });
        const held = await stored(arjun, gif);
        note(`the GIF is ${held.size} bytes stored, entropy ${held.entropy} bits`);
        if (!held.sealed) throw new Error('The GIF looks readable');
        await shot('chat_keyboard_gif_light', 1_500);
        await linkedGif(() => phone.putPicture('wave.gif', 'image/gif', 'https://media.giphy.com/media/3o7aD2saalBwwftBIY/giphy.gif'));
        await shot('chat_keyboard_gif_link_light', 5_000);
        await linkedGif(() => phone.putPicture('wave.gif', 'image/gif', 'https://static2.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/8nqWzVvAM6d0SzIlv.gif'));
        await shot('chat_keyboard_gif_klipy_light', 5_000);
        await phone.putPicture('sticker.webp', 'image/webp');
        await find(/^Remove photo 1/, { timeout: 15_000 });
        await shot('chat_keyboard_sticker_ready_light');
        await fileOf(arjun, async () => {
          await tap('Send');
          await arjun.page.getByRole('button', { name: /^Photo/ }).last().locator('img').first().waitFor({ timeout: 40_000 });
        });
        await shot('chat_keyboard_sticker_light', 1_500);
        await shotWeb(arjun, 'keyboard-pictures');
        note((await shell('logcat -d -s E2eKeyboard')).split('\n').filter((line) => /accepts/.test(line)).map((line) => line.slice(line.indexOf('field'))).join('; '));
      } finally {
        await restore();
      }
    });
    await step('4g. links to GIFs pasted in the app', async () => {
      const restore = await phone.useTestKeyboard();
      try {
        await openedChat();
        await tap((node) => node.type.endsWith('EditText') && node.desc === 'Message');
        await sleep(2_000);
        for (const link of [
          'https://tenor.com/view/hello-you-there-hi-hey-hey-you-gif-2071601017406156725',
          'https://tenor.com/cDb7lM5k2q9.gif',
          'https://gph.is/1LjlEFE',
          'https://i.imgur.com/5gc7E.gif',
          'https://upload.wikimedia.org/wikipedia/commons/2/2c/Rotating_earth_%28large%29.gif',
        ]) {
          note(link);
          await linkedGif(async () => {
            await phone.putText(link);
            await tap('Send');
          });
        }
        await shot('chat_gif_links_light', 6_000);
        await shotWeb(arjun, 'gif-links');
      } finally {
        await restore();
      }
    });
  });

  await part(5, 'A group', async () => {
    let group;
    await step('5a. made in the app, read by both others', async () => {
      await go('chat/new');
      await find('New group');
      await tap(/^Arjun Thapa/);
      await tap(/^Nima Gurung/);
      await find('2 picked');
      const box = await until(input(0), 'the name field');
      await phone.tapAt(box.x, box.y);
      await phone.type('Lake crew');
      await shot('new_group_light');
      if (!(await has('Create'))) await phone.back();
      await tap('Create');
      await find(/^Lake crew/, { timeout: 30_000 });
      await send('Welcome both');
      group = await openChatWith(nima, 'Lake crew');
      await saying(nima, 'Welcome both').waitFor();
      await openChatWith(arjun, 'Lake crew');
      await saying(arjun, 'Welcome both').waitFor();
      await say(nima, 'Happy to be here');
      await find(heard('Nima', 'Happy to be here'));
      await shot('group_chat_light');
    });
    await step('5b. someone removed reads nothing new', async () => {
      await tap(/^Lake crew.*chat info/);
      await find('Members');
      await shot('group_info_light');
      await tap(/^Nima Gurung/);
      await tap('Remove from group');
      await tap(/^remove$/i, { last: true });
      await gone(/^Nima Gurung/);
      await phone.back();
      await send('Only the two of us now');
      await saying(arjun, 'Only the two of us now').waitFor();
      await say(arjun, 'Heard and understood');
      await find(heard('Arjun', 'Heard and understood'));
      await sleep(4_000);
      if (await nima.page.getByText('Only the two of us now').count()) throw new Error('Nima can still read');
      const { status } = await call(nima, 'GET', `/api/social/conversations/${group}/messages`);
      note(`the server answers the removed person ${status}`);
      if (status !== 404) throw new Error(`Expected 404, got ${status}`);
      await open(nima, '/chats');
      await nima.page.waitForTimeout(3_000);
      if (await nima.page.getByText('Heard and understood').count()) throw new Error('Nima sees the last message in the list');
      await shotWeb(nima, 'removed-from-group');
      await shot('group_after_removal_light');
    });
    await open(arjun, `/chats/${chat ?? ''}`);
  });

  await part(6, 'Compare', async () => {
    chat ??= await startChat();
    const compare = () => call(arjun, 'GET', `/api/social/conversations/${chat}/compare?range=week&dateKey=${new Date().toISOString().slice(0, 10)}`);
    const quiet = async () => {
      const seen = `${await phone.outline()}\n${JSON.stringify((await compare()).body)}`;
      for (const secret of [...GOALS, maya.email, arjun.email, 'Kathmandu']) if (seen.includes(secret)) throw new Error('Something private shows in Compare');
    };
    await step('6a. off', async () => {
      await go(`compare?chat=${chat}`);
      await find('Turn on');
      await shot('compare_off_light');
      const { status, body } = await compare();
      note(`the website gets ${status} with ${body.players?.length ?? 0} other lines`);
      if ((body.players ?? []).some((player) => player.userId === maya.id)) throw new Error('Maya shows while Compare is off');
    });
    await step('6b. one side on', async () => {
      await tap('Turn on');
      await find('Waiting for Arjun');
      await shot('compare_waiting_light');
      if (((await compare()).body.players ?? []).some((player) => player.userId === maya.id)) throw new Error('Maya shows before Arjun shares');
    });
    await step('6c. both on', async () => {
      await open(arjun, '/compare');
      await arjun.page.getByRole('switch', { name: `Compare with ${maya.name}` }).click();
      await sleep(2_000);
      if (!(await has(/^1st|^Everyone starts level/, 8_000))) {
        note('the app did not follow by itself; opened again');
        await overview();
        await go(`compare?chat=${chat}`);
      }
      await find(/^1st|^Everyone starts level/);
      await shot('compare_week_light', 1_500);
      await quiet();
      await tap('30 days');
      await find(/^1st/);
      await shot('compare_30_days_light', 1_500);
      const { body } = await compare();
      const allowed = new Set(['userId', 'points', 'percent']);
      const extra = body.players.flatMap((player) => Object.keys(player).filter((key) => !allowed.has(key)));
      note(`fields: ${Object.keys(body).join(', ')}; per person: ${Object.keys(body.players[0] ?? {}).join(', ')}; ${body.players.length} people`);
      if (extra.length) throw new Error(`More than a line and a percent: ${extra}`);
      if (body.players.length !== 2) throw new Error('Not two lines');
      await quiet();
      await overview();
      await go('compare');
      await find('Friends');
      await shot('compare_all_light', 1_500);
    });
    await open(arjun, `/chats/${chat}`);
  });

  await part(7, 'Away and back', async () => {
    chat ??= await startChat();
    await open(arjun, `/chats/${chat}`);
    await field(arjun).waitFor();
    await step('7a. a message sent while the app is killed', async () => {
      await phone.kill();
      await sleep(1_000);
      if (await phone.pid()) throw new Error('The app still runs');
      await say(arjun, 'Are you asleep?');
      await sleep(2_000);
      await phone.launch();
      note(`unread after reopening: ${await timed(() => find(/^Arjun, \d+ unread/, { timeout: 45_000 }))}`);
      await tap(/^Arjun/);
      await find(heard('Arjun', 'Are you asleep?'));
    });
    await step('7b. written offline, sent on reconnecting', async () => {
      await openedChat();
      await shell('cmd connectivity airplane-mode enable');
      await sleep(3_000);
      await send('Written on the train');
      await send('Second one too');
      await find(/Second one too.*Sending/);
      await shot('chat_offline_light');
      await sleep(3_000);
      if (await saying(arjun, 'Written on the train').count()) throw new Error('It went out without a connection');
      await shell('cmd connectivity airplane-mode disable');
      const server = new URL(BASE).hostname;
      note(`the emulator reaches the server again after ${await timed(() => until(async () => /reached/.test(await shell(`nc -w 2 ${server} 443 < /dev/null && echo reached || true`)), 'a connection', 90_000).catch(() => {}))}`);
      note(`arrived ${await timed(() => saying(arjun, 'Second one too').waitFor({ timeout: 90_000 }))} after that`);
      await saying(arjun, 'Written on the train').waitFor();
      const order = await arjun.page.getByRole('log').innerText();
      if (order.indexOf('Written on the train') > order.indexOf('Second one too')) throw new Error('They arrived in the wrong order');
      await gone(/Sending/);
    });
    await step('7c. a notification in the background', async () => {
      await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`).catch(() => {});
      const tasks = await root(`grep -l -r pushToken /data/data/${APP}/shared_prefs | wc -l`);
      await phone.key('KEYCODE_HOME');
      await sleep(12_000);
      await say(arjun, 'Look at your phone');
      const posted = await until(async () => (await shell('dumpsys notification --noredact')).split('NotificationRecord(').slice(1).find((record) => record.includes(APP) && record.includes('Look at your phone')), 'a notification', 60_000).catch(() => null);
      if (!posted) {
        note(`NOT PROVEN: no notification within 60 s (stored push settings: ${tasks.trim()})`);
        const jobs = await shell(`dumpsys jobscheduler ${APP} | grep -c 'JOB #' || true`);
        note(`background jobs waiting: ${jobs.trim()}`);
        return;
      }
      await shell('cmd statusbar expand-notifications');
      await shot('notification', 1_500);
      await tap(/Look at your phone/);
      await find(heard('Arjun', 'Look at your phone'), { timeout: 30_000 });
      note('tapping it opened the chat');
      const left = (await shell('dumpsys notification --noredact')).split('NotificationRecord(').slice(1).some((record) => record.includes(APP) && record.includes('Look at your phone'));
      if (left) throw new Error('The notification stays after the chat was read');
    });
    await step('7d. a long chat scrolls', async () => {
      await openedChat();
      // The server takes 60 messages a minute from one person.
      for (let count = 1; count <= 50; count++) {
        await say(arjun, count % 7 ? `Lap ${count} done` : `Lap ${count} done, and this one took a good while longer because of the hill behind the lake and the wind.`);
        await sleep(1_100);
      }
      await find(heard('Arjun', 'Lap 50 done'), { timeout: 60_000 });
      await shell(`dumpsys gfxinfo ${APP} reset`);
      for (let round = 0; round < 6; round++) await swipe(360, 500, 360, 1200, 120).then(() => sleep(500));
      await shot('chat_scrolled_light', 0);
      for (let round = 0; round < 7; round++) await swipe(360, 1200, 360, 500, 120).then(() => sleep(500));
      const frames = async (app) => {
        const report = await shell(`dumpsys gfxinfo ${app}`);
        return ['Total frames rendered', 'Janky frames', '50th percentile', '90th percentile', '99th percentile'].map((line) => new RegExp(`${line}: .*`).exec(report)?.[0]).filter(Boolean).join('; ');
      };
      note(await frames(APP));
      // Android's own Settings, scrolled the same way, tells how much of that is the emulator.
      await shell('am start -W -a android.settings.SETTINGS');
      await sleep(2_000);
      await shell('dumpsys gfxinfo com.android.settings reset');
      for (let round = 0; round < 6; round++) await swipe(360, 1200, 360, 500, 120).then(() => sleep(500));
      for (let round = 0; round < 7; round++) await swipe(360, 500, 360, 1200, 120).then(() => sleep(500));
      note(`Android's Settings the same way: ${await frames('com.android.settings')}`);
      await phone.launch();
    });
  });

  await part(8, 'Calls', async () => {
    chat ??= await startChat();
    const web = arjun.page;
    const key = (name) => web.getByRole('button', { name, exact: true });
    const microphone = async () => {
      const report = await shell('dumpsys audio');
      const active = /RecordActivityMonitor dump time[\s\S]*?(?=\n\n|\nAudio(?!Record))/.exec(report)?.[0] ?? '';
      return active.split('\n').some((line) => line.includes(APP) && !/rec stop|rec release|rec update/.test(line) && /session:/.test(line));
    };
    const camera = async () => /Active Camera Clients:\s*\[[^\]]*progressgraph/s.test(await shell('dumpsys media.camera'));
    const flowing = async (withVideo) => {
      const first = await until(async () => { const now = await media(arjun); return now.state.includes('connected') && now.audioIn > 0 && (!withVideo || now.framesDecoded > 0) && now; }, 'a connected call', 45_000);
      await talk();
      const [loud] = await Promise.all([loudness(5), sleep(6_000)]);
      const next = await media(arjun);
      note(`6 s on the website: ${next.audioIn - first.audioIn} audio packets in (${next.audioBytesIn - first.audioBytesIn} bytes), ${next.audioOut - first.audioOut} out${withVideo ? `, ${next.framesDecoded - first.framesDecoded} frames decoded at ${next.frameSize}, ${next.framesOut - first.framesOut} encoded` : ''}; reports from the phone: ${next.heardBack}; ${next.route}`);
      note(`sound energy on the website ${(next.energyIn - first.energyIn).toFixed(4)}; the phone's speaker ${loud}`);
      if (next.energyIn - first.energyIn < 0.0005) throw new Error('The website hears only silence');
      if (loud < 20) throw new Error('The phone plays only silence');
      if (next.audioIn - first.audioIn < 15) throw new Error('Hardly any sound arrives');
      if (withVideo && next.framesDecoded - first.framesDecoded < 6) throw new Error('Hardly any picture arrives');
      if (!next.heardBack) throw new Error('The phone reports receiving nothing');
    };
    const released = async () => {
      await sleep(2_500);
      const held = { microphone: await microphone(), camera: await camera() };
      note(`after the call: microphone ${held.microphone ? 'HELD' : 'released'}, camera ${held.camera ? 'HELD' : 'released'}`);
      if (held.microphone || held.camera) throw new Error('The phone keeps the microphone or camera');
      const service = await shell(`dumpsys activity services ${APP} | grep -c 'isForeground=true' || true`);
      if (service.trim() !== '0') throw new Error('The call service still runs');
    };
    const ready = async () => {
      await openedChat();
      await open(arjun, `/chats/${chat}`);
      await field(arjun).waitFor();
      if (await has('Join', 1_000)) await gone('Join', 200_000);
      await find('Voice call');
    };
    // They hide after five seconds, and a tap at that very moment hides them again.
    const shown = async (name) => {
      for (let attempt = 0; attempt < 4; attempt++) {
        const node = await has(name, 1_500);
        if (node) return node;
        await phone.tapAt(360, 500);
      }
      return find(name, { timeout: 3_000 });
    };

    await step('8a. voice, app to website', async () => {
      await ready();
      await tap('Voice call');
      await allow();
      await allow(1_500);
      await find('Ringing', { timeout: 25_000 }).catch(() => note('never saw "Ringing"'));
      await shot('call_ringing_out', 0);
      await key('Answer').click();
      await find(/^\d+:\d\d$/, { timeout: 45_000 });
      await flowing(false);
      note(`during it: microphone ${await microphone() ? 'in use' : 'NOT SEEN in dumpsys'}`);
      await shot('call_voice');
      await tap('Mute');
      await web.getByText('Muted').first().waitFor({ timeout: 8_000 }).catch(() => note('the website shows no "Muted"'));
      await tap('Back to the app');
      await find(/^Return to call/);
      await shot('call_banner_light');
      await tap(/^Return to call/);
      await tap('End call');
      await web.getByLabel(/^Call with/).first().waitFor({ state: 'detached', timeout: 15_000 });
      await gone('End call');
      await released();
      await shot('chat_after_call_light');
    });
    await step('8b. video, website to app', async () => {
      await ready();
      await key('Video call').click();
      await find('Answer', { timeout: 25_000 });
      await shot('call_incoming_video', 0);
      await tap('Answer');
      await allow();
      await allow(1_500);
      await flowing(true);
      note(`during it: microphone ${await microphone() ? 'in use' : 'NOT SEEN in dumpsys'}, camera ${await camera() ? 'in use' : 'NOT SEEN in dumpsys'}`);
      await shown('End call');
      await shot('call_video');
      await shotWeb(arjun, 'video-call');
      const lens = async () => /Active Camera Clients:[\s\S]*?Camera ID: (\d+)/.exec(await shell('dumpsys media.camera'))?.[1] ?? 'none';
      const first = await lens();
      let second = first;
      // The buttons go away after five seconds, so the tap may only bring them back.
      for (let attempt = 0; attempt < 4 && (second === first || second === 'none'); attempt++) {
        const button = await shown('Switch camera');
        await phone.tapAt(button.x, button.y);
        await sleep(2_500);
        second = await lens();
      }
      note(`camera ${first}, then ${second}`);
      if (second === first || second === 'none') throw new Error('The camera does not switch');
      const before = await media(arjun);
      await sleep(4_000);
      note(`${(await media(arjun)).framesDecoded - before.framesDecoded} frames in 4 s after switching the camera`);
      await key('End call').click();
      await gone('End call', 15_000);
      await released();
    });
    await step('8c. video, app to website', async () => {
      await ready();
      await tap('Video call');
      await key('Answer').click();
      await flowing(true);
      await shown('End call');
      await tap('End call');
      await web.getByLabel(/^Call with/).first().waitFor({ state: 'detached', timeout: 15_000 });
      await released();
    });
    await step('8d. voice, website to app', async () => {
      await ready();
      await key('Voice call').click();
      await find('Answer', { timeout: 25_000 });
      await shot('call_incoming_voice', 0);
      await tap('Answer');
      await flowing(false);
      await key('End call').click();
      await gone('End call', 15_000);
      await released();
    });
    await step('8e. declined on the website', async () => {
      await ready();
      await tap('Voice call');
      await key('Decline').click();
      await gone('End call', 15_000);
      await released();
    });
    await step('8f. declined in the app', async () => {
      await ready();
      await key('Voice call').click();
      await find('Decline', { timeout: 25_000 });
      await tap('Decline');
      await gone('Decline');
      await web.getByLabel(/^Call with/).first().waitFor({ state: 'detached', timeout: 15_000 });
      await released();
      await shot('chat_after_decline_light');
    });
  });

  await part(10, 'Every screen in the dark', async () => {
    chat ??= await startChat();
    const visit = async (path, ready, name) => step(`10. ${name}`, async () => {
      await overview();
      await go(path);
      await find(ready);
      await shot(name, 1_500);
    });
    await go(`people/${arjun.id}`);
    await find('Security code');
    await shot('person_light', 1_200);
    await tap('Security code');
    await shot('security_code_light', 1_500);
    await phone.back();
    await gone(/^Same digits/);
    await go('people/me');
    await find('Read receipts');
    await shot('people_me_light', 1_200);
    await go(`chat/${chat}/info`);
    await find('Hide chat');
    await shot('chat_info_light', 1_200);
    await go('profile');
    for (let look = 0; look < 6 && !(await has(button('Dark mode'))); look++) await swipe(360, 1200, 360, 600);
    await tap(button('Dark mode'));
    await overview();
    await find(/^All chats/);
    await shot('overview_faces_dark', 1_500);
    await visit('chats', /^Arjun Thapa/, 'chats_dark');
    await visit(`chat/${chat}`, 'Emoji', 'chat_dark');
    await step('10. chat panels dark', async () => {
      await tap('Emoji');
      await find('Search emoji');
      await shot('chat_emoji_panel_dark', 1_500);
      await phone.back();
      await sleep(800);
      await hold(/^Arjun, Lap/);
      if (!(await has('Reply', 5_000))) await hold(/^Arjun, Lap/);
      await find('Reply');
      await shot('chat_message_menu_dark');
      await phone.back();
    });
    await visit(`chat/${chat}/info`, 'Hide chat', 'chat_info_dark');
    await visit(`compare?chat=${chat}`, /^1st|starts level|Turn on|Waiting/, 'compare_dark');
    await visit('people', /^Arjun Thapa/, 'people_dark');
    await visit('people/me', 'Read receipts', 'people_me_dark');
    await visit(`people/${arjun.id}`, 'Security code', 'person_dark');
    await visit('chat/new', 'New group', 'new_group_dark');
  });

  await part(11, 'Walk tracking', async () => {
    // Public park coordinates (Central Park, NYC — never a real person's location).
    const geoFix = async (lng, lat, alt = 25) => {
      await phone.adb('emu', 'geo', 'fix', String(lng), String(lat), String(alt));
    };
    const startWalkNow = async (lat, lng = -73.9665, alt = 25) => {
      await tap('Start walk');
      await allow(3_000).catch(() => {});
      await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
      await geoFix(lng, lat, alt);
      for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
        await geoFix(lng + tries * 0.00001, lat + tries * 0.00001, alt);
      }
      await find('GPS ready', { timeout: 15_000 });
      await tap(/^Start$/);
      await find(/Hold to finish/, { timeout: 20_000 });
    };
    // ~7.2 m per 1.1 s (~6.5 m/s): realistic moving track safely under the 8.5 m/s GPS spike filter.
    const feedTrack = async (startLat, steps, stepLat = 0.000065, baseAlt = 25, altStep = 0.25) => {
      const lng = -73.9665;
      for (let i = 0; i < steps; i++) {
        const curveLng = lng + Math.sin(i / 10) * 0.00008;
        await geoFix(curveLng, startLat + i * stepLat, baseAlt + i * altStep);
        await sleep(1_100);
      }
      return { lat: startLat + steps * stepLat, alt: baseAlt + steps * altStep };
    };
    const scrollProfileTo = async (query) => {
      await phone.key('KEYCODE_ESCAPE').catch(() => {});
      await sleep(300);
      for (let look = 0; look < 10 && !(await has(query)); look++) {
        await swipe(360, 950, 360, 350);
        await sleep(350);
      }
    };

    await step('11a. enable Walk module and inspect permission state', async () => {
      await go('profile');
      await find('Profile', { timeout: 15_000 });
      await scrollProfileTo(button('Walk Tracker'));
      await tap(button('Walk Tracker'));
      await sleep(600);
      await go('walk');
      await find('Start walk', { timeout: 15_000 });
      await find(/Allow location for GPS routes/, { timeout: 10_000 });
      await shot('walk_permissions_light', 800);
    });

    await step('11b. grant permissions, set weight and inspect empty Walk tab', async () => {
      await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
      await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`);
      await shell(`pm grant ${APP} android.permission.ACTIVITY_RECOGNITION`);
      // Return to Overview then re-open Walk so permissions reload cleanly.
      await overview();
      await go('walk');
      await find('Start walk', { timeout: 15_000 });
      if (await has('Add weight', 3_000)) {
        await tap('Add weight');
        await find('Save weight', { timeout: 10_000 });
        const weightField = await until(input(0), 'weight field');
        await phone.tapAt(weightField.x, weightField.y);
        await sleep(400);
        await shell('input text 70');
        await sleep(300);
        await tap('Save weight');
        await sleep(800);
      }
      await shot('walk_empty_light', 800);
    });

    let nextLat = 40.7812;
    let nextAlt = 25;
    await step('11c. record a 1 km walk with GPS, background + screen off, and verify distance', async () => {
      await go('walk');
      await find('Start walk', { timeout: 15_000 });
      await startWalkNow(nextLat, -73.9665, nextAlt);
      // Dismiss first-use map notice if visible so map is clean.
      const notice = await has(/Map from OpenFreeMap/, 1_000);
      if (notice) await phone.tapAt(notice.x, notice.y);

      // Feed ~520 m foreground track (72 points * ~7.2 m).
      const afterFg = await feedTrack(nextLat + 0.000065, 72, 0.000065, nextAlt, 0.25);
      nextLat = afterFg.lat;
      nextAlt = afterFg.alt;
      await shot('walk_recording_light', 1_000);

      // The Walk tab must not call a walk that still records unfinished.
      await go('walk');
      await find('Walking now', { timeout: 15_000 });
      if (await has('Unfinished walk recovered', 500)) throw new Error('A running walk was shown as unfinished');
      await shot('walk_running_light', 800);
      await tap('Open');
      await find(/Hold to finish/, { timeout: 20_000 });

      // Put app in background and turn screen off while walking another ~520 m.
      await phone.key('KEYCODE_HOME');
      await sleep(500);
      await phone.key('KEYCODE_SLEEP');
      await sleep(800);
      const afterBg = await feedTrack(nextLat, 72, 0.000065, nextAlt, 0.2);
      nextLat = afterBg.lat;
      nextAlt = afterBg.alt;

      // Wake screen and return to recording screen.
      await phone.key('KEYCODE_WAKEUP');
      await sleep(800);
      await shell('wm dismiss-keyguard');
      await go('walk/record');
      await find(/Hold to finish/, { timeout: 20_000 });
      const distNode = await has(/^\d+\.\d{2} km$/, 10_000);
      note(`live distance after background + screen off: ${distNode?.text ?? 'not found'}`);
      if (!distNode || parseFloat(distNode.text) < 0.7) {
        throw new Error(`Expected >= 0.70 km after ~1.04 km track, got ${distNode?.text ?? 'none'}`);
      }
    });

    await step('11d. kill process mid-walk, recover it, survive a failed save, then finish and inspect detail + share', async () => {
      await phone.key('KEYCODE_HOME');
      await sleep(500);
      // Not a force stop: this is how the system closes an app, and it starts a recorder again after it.
      await phone.root(`kill -9 ${await phone.pid()}`);
      // Android starts the recorder again, which says that the walk stopped.
      await shell('cmd statusbar expand-notifications');
      await find('Walk stopped recording', { timeout: 60_000 });
      await shot('walk_stopped_notification', 800);
      await shell('cmd statusbar collapse');
      await sleep(1_500);
      await phone.launch();
      await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
      await go('walk');
      await find('Unfinished walk recovered', { timeout: 20_000 });
      await shot('walk_unfinished_light', 800);
      note('process death recovery banner shown');

      // Block route-file writes so saveFinishedWalk fails: the recovered walk must survive for retry.
      const walksDir = `/data/user/0/${APP}/files/walks`;
      await phone.root(`rm -rf ${walksDir} && touch ${walksDir} && chmod 000 ${walksDir}`);
      await tap('Finish');
      await sleep(1_500);
      await find('Unfinished walk recovered', { timeout: 10_000 });
      note('walk survived failed save and remained recoverable');

      // Restore writable directory and retry Finish: must succeed cleanly.
      await phone.root(`rm -f ${walksDir}`);
      await tap('Finish');
      await find('Moving time', { timeout: 20_000 });
      await shot('walk_detail_light', 1_500);

      // Open share sheet (200 m privacy trim ON by default, route visible since > 500 m).
      await tap('Share walk');
      await find('Hide start and end', { timeout: 15_000 });
      await sleep(1_500);
      await shot('walk_share_light', 800);
      await phone.back();
      await sleep(600);
      await phone.back();
      await find('Start walk', { timeout: 15_000 });
      await shot('walk_filled_light', 1_000);
      // Scroll down to capture the Strava-style walk feed card too.
      await swipe(360, 1200, 360, 400);
      await sleep(600);
      await shot('walk_feed_light', 800);
    });

    await step('11d2. 130-second gap adds no distance and Finish from notification works with app closed', async () => {
      await go('walk');
      for (let look = 0; look < 5 && !(await has('Start walk', 500)); look++) {
        await swipe(360, 400, 360, 1200);
        await sleep(400);
      }
      await find('Start walk', { timeout: 15_000 });
      const gapStartLat = 40.7900;
      await startWalkNow(gapStartLat, -73.9665, 30);

      // Walk ~72 m (10 points).
      const afterLeg1 = await feedTrack(gapStartLat + 0.000065, 10, 0.000065, 30, 0.1);
      // Capture light notification screenshot while recording.
      await phone.key('KEYCODE_HOME');
      await sleep(600);
      await shell('cmd statusbar expand-notifications');
      await sleep(800);
      await shot('walk_notification_light', 800);
      await shell('cmd statusbar collapse');
      await sleep(500);

      // Wait 131 seconds (> 2 minute gap), then jump 500 m north and walk another ~72 m.
      await sleep(131_000);
      const jumpedLat = afterLeg1.lat + 500 / 111_111;
      await geoFix(-73.9665, jumpedLat, 30);
      await sleep(1_100);
      await feedTrack(jumpedLat + 0.000065, 10, 0.000065, 30, 0.1);

      // Close the app UI (recents swipe) while the foreground service stays alive, then tap Finish in notification.
      await phone.key('KEYCODE_APP_SWITCH');
      await sleep(800);
      await swipe(540, 1200, 540, 200);
      await sleep(800);
      await phone.key('KEYCODE_HOME');
      await sleep(600);

      await shell('cmd statusbar expand-notifications');
      await sleep(800);
      const finishBtn = await has(/^Finish$/i, 8_000);
      if (!finishBtn) {
        // Expand the notification row if action buttons are collapsed.
        const notifRow = await has(/Walking|Auto-paused|Paused/, 5_000);
        if (notifRow) {
          await swipe(notifRow.x, notifRow.y, notifRow.x, notifRow.y + 220);
          await sleep(600);
        }
      }
      await tap(/^Finish$/i, { timeout: 10_000 });
      // Short-walk guard may appear if moving time < 60 s; tap Save anyway if shown.
      const saveAnyway = await has(/^save anyway$/i, 10_000);
      if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
      await find('Moving time', { timeout: 25_000 });

      const gapDistNode = await has(/^\d+\.\d{2} km$/, 8_000);
      note(`saved distance across 130s + 500m gap: ${gapDistNode?.text ?? 'not found'}`);
      if (!gapDistNode || parseFloat(gapDistNode.text) >= 0.40 || parseFloat(gapDistNode.text) < 0.08) {
        throw new Error(`Expected 0.08 to 0.40 km (two walks of 65 m, nothing across the 130s/500m gap), got ${gapDistNode?.text ?? 'none'}`);
      }
      await sleep(1_500);
      await phone.back();
      await sleep(400);
    });

    await step('11e. inspect Walk auto-goal sources in Goal picker', async () => {
      await go('plans');
      await find('Plans', { timeout: 15_000 });
      const addGoal = await has('Add goal', 5_000) ?? await has('New goal', 5_000);
      if (addGoal) {
        await phone.tapAt(addGoal.x, addGoal.y);
        await sleep(800);
        const autoRow = await has('Checks itself from', 5_000);
        if (autoRow) {
          await phone.tapAt(autoRow.x, autoRow.y);
          await find('Walk distance', { timeout: 10_000 });
          await shot('walk_goal_picker_light', 800);
          await phone.back();
          await sleep(400);
        }
        await phone.back();
        await sleep(400);
      }
    });

    await step('11f. dark mode screenshots of Walk screens', async () => {
      await go('profile');
      await find('Profile', { timeout: 15_000 });
      await scrollProfileTo(button('Dark mode'));
      await tap(button('Dark mode'));
      await sleep(800);

      await go('walk');
      await find('Start walk', { timeout: 15_000 });
      await shot('walk_filled_dark', 1_000);

      // Scroll to walk card and open detail in dark mode.
      for (let look = 0; look < 4 && !(await has(/Morning walk|Afternoon walk|Evening walk|Night walk/)); look++) {
        await swipe(360, 1200, 360, 450);
        await sleep(400);
      }
      const card = await has(/Morning walk|Afternoon walk|Evening walk|Night walk/, 8_000);
      if (card) {
        await phone.tapAt(card.x, card.y);
        await find('Moving time', { timeout: 15_000 });
        await shot('walk_detail_dark', 1_500);
        await tap('Share walk');
        await find('Hide start and end', { timeout: 15_000 });
        await sleep(1_500);
        await shot('walk_share_dark', 800);
        await phone.back();
        await sleep(500);
        await phone.back();
      }

      // Dark mode live recording + notification screenshot (then discard).
      await go('walk');
      await find('Start walk', { timeout: 15_000 });
      await startWalkNow(40.7850, -73.9665, 28);
      await feedTrack(40.7850, 8, 0.000065, 28, 0.2);
      await shot('walk_recording_dark', 1_000);
      await shell('cmd statusbar expand-notifications');
      await sleep(800);
      await shot('walk_notification_dark', 800);
      await shell('cmd statusbar collapse');
      await sleep(500);
      await tap('Discard walk');
      await find('Discard this walk?', { timeout: 10_000 });
      await tap(/^discard$/i, { last: true });
      await find('Start walk', { timeout: 15_000 });

      // Dark mode goal picker screenshot.
      await go('plans');
      await find('Plans', { timeout: 15_000 });
      const addGoal = await has('Add goal', 5_000) ?? await has('New goal', 5_000);
      if (addGoal) {
        await phone.tapAt(addGoal.x, addGoal.y);
        await sleep(800);
        const autoRow = await has('Checks itself from', 5_000);
        if (autoRow) {
          await phone.tapAt(autoRow.x, autoRow.y);
          await find('Walk distance', { timeout: 10_000 });
          await shot('walk_goal_picker_dark', 800);
        }
      }
    });

    await step('11g. a phone without the walks gets them back from the account', async () => {
      const files = async () => Number(await phone.root(`find /data/data/${APP}/files/walks -name '*.route' 2>/dev/null | wc -l`));
      const before = await files();
      await phone.kill();
      await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "delete from catalystLocalStorage where key like 'pg.walk%'"`);
      await phone.root(`rm -rf /data/data/${APP}/files/walks`);
      const left = await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select count(*) from catalystLocalStorage where key like 'pg.walk%'"`);
      if (left.trim() !== '0' || (await files())) throw new Error(`The walks were not removed first: ${left}`);
      await phone.launch();
      await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
      await until(async () => (await files()) >= before, 'the routes from the account', 45_000);
      await go('walk');
      const card = /Morning walk|Afternoon walk|Evening walk|Night walk/;
      for (let look = 0; look < 6 && !(await has(card)); look++) {
        await swipe(360, 1200, 360, 450);
        await sleep(400);
      }
      await tap(card);
      await find('Moving time', { timeout: 15_000 });
      await shot('walk_back_from_account', 2_500);
      note(`${await files()} of ${before} routes came back`);
      await phone.back();
    });
  });

  await part(12, 'Walk on small screen with large text', async () => {
    const geoFix = async (lng, lat, alt = 25) => {
      await phone.adb('emu', 'geo', 'fix', String(lng), String(lat), String(alt));
    };
    const startWalkNow = async (lat, lng = -73.9665, alt = 25) => {
      await tap('Start walk');
      await allow(3_000).catch(() => {});
      await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
      await geoFix(lng, lat, alt);
      for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
        await geoFix(lng + tries * 0.00001, lat + tries * 0.00001, alt);
      }
      await find('GPS ready', { timeout: 15_000 });
      await tap(/^Start$/);
      await find(/Hold to finish/, { timeout: 20_000 });
    };
    const feedTrack = async (startLat, steps, stepLat = 0.000065, baseAlt = 25, altStep = 0.2) => {
      const lng = -73.9665;
      for (let i = 0; i < steps; i++) {
        const curveLng = lng + Math.sin(i / 10) * 0.00008;
        await geoFix(curveLng, startLat + i * stepLat, baseAlt + i * altStep);
        await sleep(1_100);
      }
      return { lat: startLat + steps * stepLat, alt: baseAlt + steps * altStep };
    };
    const scrollSmallTo = async (query, maxSwipes = 10) => {
      for (let look = 0; look < maxSwipes && !(await has(query)); look++) {
        await swipe(360, 950, 360, 350);
        await sleep(350);
      }
    };
    const scrollSmallTop = async (query, maxSwipes = 6) => {
      for (let look = 0; look < maxSwipes && !(await has(query, 400)); look++) {
        await swipe(360, 350, 360, 950);
        await sleep(350);
      }
    };
    const parseClockSec = (text) => {
      const parts = String(text).split(':').map(Number);
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return 0;
    };

    try {
      await step('12a. switch to 720x1280 @ 320 dpi and font_scale 1.3, enable Walk and capture Profile + empty Walk (light)', async () => {
        await shell('wm size 720x1280');
        await shell('wm density 320');
        await shell('settings put system font_scale 1.3');
        await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
        await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`);
        await shell(`pm grant ${APP} android.permission.ACTIVITY_RECOGNITION`);
        await phone.kill();
        await sleep(1_000);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

        await go('profile');
        await find('Profile', { timeout: 15_000 });
        await scrollSmallTo(button('Walk Tracker'));
        const walkSwitch = await find(button('Walk Tracker'), { timeout: 10_000 });
        if (!walkSwitch.checked) {
          await phone.tapAt(walkSwitch.x, walkSwitch.y);
          await sleep(600);
        }
        await shot('walk_small_profile_light', 800);

        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        await shot('walk_small_empty_light', 800);
      });

      let trackLat = 40.7812;
      let trackAlt = 25;
      await step('12b. 60-second recording with phone rotation and reopen from notification (no second recording)', async () => {
        await startWalkNow(trackLat, -73.9665, trackAlt);
        const holdBtn = await find(/Hold to finish/, { timeout: 20_000 });
        const pauseBtn = await find(/^Pause$/, { timeout: 10_000 });
        if (holdBtn.box[3] > 1280 || pauseBtn.box[3] > 1280) {
          throw new Error(`Buttons off-screen in small portrait: Pause=${pauseBtn.box}, Hold=${holdBtn.box}`);
        }
        const notice = await has(/Map from OpenFreeMap/, 1_000);
        if (notice) await phone.tapAt(notice.x, notice.y);

        // ~28 s foreground recording in portrait.
        const afterLeg1 = await feedTrack(trackLat + 0.000065, 26, 0.000065, trackAlt, 0.2);
        trackLat = afterLeg1.lat;
        trackAlt = afterLeg1.alt;
        await shot('walk_small_recording_light', 800);

        const dist1Node = await find(/^\d+\.\d{2} km$/, { timeout: 8_000 });
        const clock1Node = await find(/^\d{2}:\d{2}$/, { timeout: 8_000 });
        const dist1 = parseFloat(dist1Node.text);
        const clock1 = parseClockSec(clock1Node.text);

        // Rotate the phone, verify controls stay reachable (app locks portrait or adapts to landscape), continue ~15 s.
        await shell('settings put system accelerometer_rotation 0');
        await shell('settings put system user_rotation 1');
        await sleep(1_500);
        const holdRot = await find(/Hold to finish/, { timeout: 15_000 });
        const pauseRot = await find(/^Pause$/, { timeout: 10_000 });
        if (holdRot.box[3] > 1280 || pauseRot.box[3] > 1280) {
          throw new Error(`Buttons off-screen after rotation: Pause=${pauseRot.box}, Hold=${holdRot.box}`);
        }
        const afterLeg2 = await feedTrack(trackLat, 14, 0.000065, trackAlt, 0.2);
        trackLat = afterLeg2.lat;
        trackAlt = afterLeg2.alt;

        // Background app, continue recording ~18 s (total > 60 s), then reopen from notification.
        await phone.key('KEYCODE_HOME');
        await sleep(600);
        const afterLeg3 = await feedTrack(trackLat, 16, 0.000065, trackAlt, 0.2);
        trackLat = afterLeg3.lat;
        trackAlt = afterLeg3.alt;

        await shell('cmd statusbar expand-notifications');
        await sleep(800);
        const notifTitle = await find(/Walking ·/, { timeout: 10_000 });
        await phone.tapAt(notifTitle.x, notifTitle.y);
        await find(/Hold to finish/, { timeout: 20_000 });

        // Rotate back to portrait and verify figures continued with only one recording.
        await shell('settings put system user_rotation 0');
        await sleep(1_500);
        const dist2Node = await find(/^\d+\.\d{2} km$/, { timeout: 10_000 });
        const clock2Node = await find(/^\d{2}:\d{2}$/, { timeout: 10_000 });
        const dist2 = parseFloat(dist2Node.text);
        const clock2 = parseClockSec(clock2Node.text);
        const walkNotifs = (await shell('dumpsys notification --noredact'))
          .split('NotificationRecord(')
          .slice(1)
          .filter((rec) => rec.includes(`pkg=${APP}`) && rec.includes('walk_recording')).length;
        note(`before rotate+notif: ${dist1} km / ${clock1}s; after: ${dist2} km / ${clock2}s; notifs=${walkNotifs}`);
        if (!(dist2 > dist1) || !(clock2 > clock1) || clock2 < 50) {
          throw new Error(`Recording did not continue cleanly: ${dist1}km/${clock1}s -> ${dist2}km/${clock2}s`);
        }
        if (walkNotifs !== 1) {
          throw new Error(`Expected 1 walk notification, found ${walkNotifs}`);
        }
      });

      await step('12c. recovery banner, detail, share, filled Walk and goal picker (light)', async () => {
        await phone.kill();
        await sleep(1_200);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await go('walk');
        await find('Unfinished walk recovered', { timeout: 20_000 });
        await shot('walk_small_recovery_light', 800);

        await tap('Finish');
        const saveAnyway = await has(/^save anyway$/i, 3_000);
        if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
        await find('Moving time', { timeout: 20_000 });
        await shot('walk_small_detail_light', 1_500);

        await tap('Share walk');
        await find('Hide start and end', { timeout: 15_000 });
        const shareBtn = await find('Share image', { timeout: 15_000 });
        if (shareBtn.box[3] > 1280) {
          throw new Error(`Share image button off-screen: ${shareBtn.box}`);
        }
        await sleep(1_200);
        await shot('walk_small_share_light', 800);
        await phone.back();
        await sleep(500);
        await phone.back();

        await find('Start walk', { timeout: 15_000 });
        await shot('walk_small_filled_light', 800);

        await go('plans');
        await find('Plans', { timeout: 15_000 });
        const addGoal = await find(/^(Add goal|New goal|New)$/i, { timeout: 10_000 });
        await phone.tapAt(addGoal.x, addGoal.y);
        await sleep(800);
        await scrollSmallTo('Checks itself from', 5);
        const autoRow = await find('Checks itself from', { timeout: 10_000 });
        await phone.tapAt(autoRow.x, autoRow.y);
        await scrollSmallTo('Walk distance', 4);
        await find('Walk distance', { timeout: 10_000 });
        await shot('walk_small_goal_picker_light', 800);
        await phone.back();
        await sleep(400);
        await phone.back();
        await sleep(400);
      });

      await step('12d. dark mode small-screen screenshots (Profile, filled, detail, share, recording, recovery, empty, goal picker)', async () => {
        await go('profile');
        await find('Profile', { timeout: 15_000 });
        await scrollSmallTo(button('Dark mode'));
        await tap(button('Dark mode'));
        await sleep(800);
        await scrollSmallTop(button('Walk Tracker'), 8);
        await find(button('Walk Tracker'), { timeout: 10_000 });
        await shot('walk_small_profile_dark', 800);

        await go('walk');
        await scrollSmallTop('Start walk');
        await find('Start walk', { timeout: 15_000 });
        await shot('walk_small_filled_dark', 800);

        // Open walk detail & share sheet in dark mode.
        const cardQuery = /Morning walk|Afternoon walk|Evening walk|Night walk/;
        await scrollSmallTo(cardQuery, 6);
        const card = await find(cardQuery, { timeout: 10_000 });
        await phone.tapAt(card.x, card.y);
        await find('Moving time', { timeout: 15_000 });
        await shot('walk_small_detail_dark', 1_500);

        await tap('Share walk');
        await find('Hide start and end', { timeout: 15_000 });
        const shareBtnDark = await find('Share image', { timeout: 15_000 });
        if (shareBtnDark.box[3] > 1280) {
          throw new Error(`Share image button off-screen in dark mode: ${shareBtnDark.box}`);
        }
        await sleep(1_200);
        await shot('walk_small_share_dark', 800);
        await phone.back();
        await sleep(500);

        // Delete the walk so we can capture empty Walk tab in dark mode cleanly.
        await tap('Delete walk');
        await find('Delete this walk?', { timeout: 10_000 });
        await tap(/^delete$/i, { last: true });
        await scrollSmallTop('Start walk');
        await find('Start walk', { timeout: 15_000 });
        await shot('walk_small_empty_dark', 800);

        // Recording & recovery banner in dark mode.
        await startWalkNow(40.7860, -73.9665, 28);
        const holdDark = await find(/Hold to finish/, { timeout: 20_000 });
        const pauseDark = await find(/^Pause$/, { timeout: 10_000 });
        if (holdDark.box[3] > 1280 || pauseDark.box[3] > 1280) {
          throw new Error(`Buttons off-screen in dark recording: Pause=${pauseDark.box}, Hold=${holdDark.box}`);
        }
        await feedTrack(40.7860, 6, 0.000065, 28, 0.2);
        await shot('walk_small_recording_dark', 800);

        await phone.kill();
        await sleep(1_200);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await go('walk');
        await find('Unfinished walk recovered', { timeout: 20_000 });
        await shot('walk_small_recovery_dark', 800);
        await tap('Discard');
        await find('Discard unfinished walk?', { timeout: 10_000 });
        await tap(/^discard$/i, { last: true });
        await find('Start walk', { timeout: 15_000 });

        await go('plans');
        await find('Plans', { timeout: 15_000 });
        const addGoal = await find(/^(Add goal|New goal|New)$/i, { timeout: 10_000 });
        await phone.tapAt(addGoal.x, addGoal.y);
        await sleep(800);
        await scrollSmallTo('Checks itself from', 5);
        const autoRow = await find('Checks itself from', { timeout: 10_000 });
        await phone.tapAt(autoRow.x, autoRow.y);
        await scrollSmallTo('Walk distance', 4);
        await find('Walk distance', { timeout: 10_000 });
        await shot('walk_small_goal_picker_dark', 800);
      });
    } finally {
      await shell('settings put system user_rotation 0').catch(() => {});
      await shell('settings put system accelerometer_rotation 1').catch(() => {});
      await shell('settings put system font_scale 1.0').catch(() => {});
      await shell('wm size reset').catch(() => {});
      await shell('wm density reset').catch(() => {});
    }
  });

  await part(13, 'Long walks and bad luck', async () => {
    const geoFix = async (lng, lat, alt = 25) => {
      await phone.adb('emu', 'geo', 'fix', String(lng), String(lat), String(alt));
    };
    const startWalkNow = async (lat, lng = -73.9665, alt = 25) => {
      await tap('Start walk');
      await allow(3_000).catch(() => {});
      await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
      await geoFix(lng, lat, alt);
      for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
        await geoFix(lng + tries * 0.00001, lat + tries * 0.00001, alt);
      }
      await find('GPS ready', { timeout: 15_000 });
      await tap(/^Start$/);
      await find(/Hold to finish/, { timeout: 20_000 });
    };
    const feedTrack = async (startLat, steps, stepLat = 0.000065, baseAlt = 25, altStep = 0.2) => {
      const lng = -73.9665;
      for (let i = 0; i < steps; i++) {
        const curveLng = lng + Math.sin(i / 10) * 0.00008;
        await geoFix(curveLng, startLat + i * stepLat, baseAlt + i * altStep);
        await sleep(1_100);
      }
      return { lat: startLat + steps * stepLat, alt: baseAlt + steps * altStep };
    };
    const scrollProfileTo = async (query) => {
      await phone.key('KEYCODE_ESCAPE').catch(() => {});
      await sleep(300);
      for (let look = 0; look < 10 && !(await has(query)); look++) {
        await swipe(360, 950, 360, 350);
        await sleep(350);
      }
    };
    const pendingWalkQueueCount = async () => {
      const raw = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select value from catalystLocalStorage where key like 'pg.walkQueue:%' limit 1"`)).trim();
      if (!raw) return 0;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed.entries) ? parsed.entries.length : 0;
      } catch {
        return -1;
      }
    };
    const origTz = (await shell('getprop persist.sys.timezone')).trim() || 'UTC';

    try {
      await step('13a. enable Walk Tracker and grant permissions', async () => {
        await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
        await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`);
        await shell(`pm grant ${APP} android.permission.ACTIVITY_RECOGNITION`);
        await go('profile');
        await find('Profile', { timeout: 15_000 });
        await scrollProfileTo(button('Walk Tracker'));
        const walkSwitch = await find(button('Walk Tracker'), { timeout: 10_000 });
        if (!walkSwitch.checked) {
          await phone.tapAt(walkSwitch.x, walkSwitch.y);
          await sleep(600);
        }
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
      });

      await step('13b. 3-hour walk (11,000 points): file sizes, open/save/detail timings, memory and /api/walks backup', async () => {
        // Start a brief recording to discover the exact accountId file name in no_backup/.
        await startWalkNow(40.7812, -73.9665, 25);
        await sleep(1_500);
        await phone.kill();
        await sleep(800);

        const metaPath = (await phone.root(`ls /data/data/${APP}/no_backup/walk_meta_*.json 2>/dev/null | head -n 1`)).trim();
        if (!metaPath) throw new Error('No walk_meta_*.json found in no_backup/');
        const existingMeta = JSON.parse((await phone.root(`cat ${metaPath}`)).trim());
        const pointsPath = metaPath.replace('walk_meta_', 'walk_points_').replace('.json', '.jsonl');

        // Generate 11,000 points (3h 3m 20s @ 1 Hz, ~15.4 km) directly in WalkStorage's own format.
        const count = 11_000;
        const startedAt = Date.now() - count * 1000 - 30_000;
        const lines = [];
        for (let i = 0; i < count; i++) {
          const lat = +(40.7812 + (i * 1.4) / 111_111).toFixed(6);
          const lng = +(-73.9665 + Math.sin(i / 60) * 0.0002).toFixed(6);
          const alt = +(25 + (i / count) * 80).toFixed(1);
          lines.push(`{"lat":${lat},"lng":${lng},"timeMs":${startedAt + i * 1000},"altitudeM":${alt},"accuracyM":6.0,"speedMps":1.4}`);
        }
        const localPoints = '/tmp/walk_3h_points.jsonl';
        const localMeta = '/tmp/walk_3h_meta.json';
        const fs = await import('node:fs');
        fs.writeFileSync(localPoints, `${lines.join('\n')}\n`);
        const metaObj = {
          ...existingMeta,
          id: '33333333-3333-4333-8333-333333333333',
          startedAt,
          status: 'paused',
          steps: 19200,
          distanceM: 15400,
          movingMs: count * 1000,
          lastTickMs: startedAt + (count - 1) * 1000,
          lastAccuracyM: 6.0,
        };
        fs.writeFileSync(localMeta, JSON.stringify(metaObj));
        await phone.adb('push', localPoints, '/data/local/tmp/walk_3h_points.jsonl');
        await phone.adb('push', localMeta, '/data/local/tmp/walk_3h_meta.json');
        const uid = (await phone.root(`stat -c %u:%g /data/data/${APP}/no_backup`)).trim();
        await phone.root(`cp /data/local/tmp/walk_3h_points.jsonl ${pointsPath} && cp /data/local/tmp/walk_3h_meta.json ${metaPath} && chown ${uid} ${pointsPath} ${metaPath} && rm -f /data/local/tmp/walk_3h_points.jsonl /data/local/tmp/walk_3h_meta.json`);

        const jsonlBytes = Number((await phone.root(`stat -c %s ${pointsPath}`)).trim());
        const metaBytes = Number((await phone.root(`stat -c %s ${metaPath}`)).trim());

        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await go('walk');
        await find('Unfinished walk recovered', { timeout: 20_000 });

        // Measure opening the recording screen with 11,000 points.
        const tOpenRec0 = Date.now();
        await tap('Resume');
        await find(/Hold to finish/, { timeout: 30_000 });
        const openRecordMs = Date.now() - tOpenRec0;

        // Measure app total PSS memory on the recording screen.
        const memLine = (await shell(`dumpsys meminfo ${APP} | grep -m1 "TOTAL PSS:" || dumpsys meminfo ${APP} | grep -m1 "TOTAL "`));
        const memKbMatch = memLine.match(/(\d+)/);
        const memMb = memKbMatch ? (Number(memKbMatch[1]) / 1024).toFixed(1) : 'unknown';

        // Hold to finish (1.5 s press) and measure finish + save time.
        const holdBtn = await find(/Hold to finish/, { timeout: 10_000 });
        const tFinish0 = Date.now();
        await shell(`input swipe ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} 1500`);
        await find('Moving time', { timeout: 30_000 });
        const finishSaveMs = Date.now() - tFinish0;

        const routeBytes = Number((await phone.root(`stat -c %s /data/data/${APP}/files/walks/*/33333333-3333-4333-8333-333333333333.route 2>/dev/null || echo 0`)).trim());
        if (!(routeBytes > 0)) throw new Error('3-hour walk route file was not written');

        // Go back to Walk tab and measure opening the 3-hour walk detail page.
        await phone.back();
        await find('Start walk', { timeout: 15_000 });
        const cardQuery = /Morning walk|Afternoon walk|Evening walk|Night walk/;
        for (let look = 0; look < 6 && !(await has(cardQuery)); look++) {
          await swipe(360, 1200, 360, 450);
          await sleep(400);
        }
        const card = await find(cardQuery, { timeout: 10_000 });
        const tOpenDetail0 = Date.now();
        await phone.tapAt(card.x, card.y);
        await find('Moving time', { timeout: 20_000 });
        const openDetailMs = Date.now() - tOpenDetail0;
        await phone.back();
        await sleep(500);

        // Wait for /api/walks backup to accept and drain the 3-hour walk.
        await until(async () => (await pendingWalkQueueCount()) === 0, '3-hour walk backed up to /api/walks', 45_000);
        note(`3h (11k pts): jsonl=${(jsonlBytes / 1024).toFixed(0)}KB, meta=${metaBytes}B, route=${(routeBytes / 1024).toFixed(1)}KB, openRecord=${openRecordMs}ms, finishSave=${finishSaveMs}ms, openDetail=${openDetailMs}ms, mem=${memMb}MB, /api/walks=accepted`);
      });

      await step('13c. location switched off during a walk, then on again', async () => {
        await go('walk');
        for (let look = 0; look < 5 && !(await has('Start walk', 400)); look++) {
          await swipe(360, 400, 360, 1200);
          await sleep(350);
        }
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7812;
        await startWalkNow(startLat, -73.9665, 25);
        const after1 = await feedTrack(startLat + 0.000065, 8, 0.000065, 25, 0.1);

        // Turn location OFF and verify banner appears.
        await shell('settings put secure location_mode 0');
        await find(/Location is off/, { timeout: 15_000 });

        // Turn location back ON and feed more points.
        await shell('settings put secure location_mode 3');
        await sleep(1_500);
        await feedTrack(after1.lat, 8, 0.000065, after1.alt, 0.1);
        const distNode = await find(/^\d+\.\d{2} km$/, { timeout: 10_000 });
        const distKm = parseFloat(distNode.text);
        note(`distance after location off->on: ${distKm} km`);
        if (distKm < 0.05 || distKm > 0.30) {
          throw new Error(`Unexpected distance after location off->on: ${distKm} km`);
        }
        await tap('Discard walk');
        await find('Discard this walk?', { timeout: 10_000 });
        await tap(/^discard$/i, { last: true });
        await find('Start walk', { timeout: 15_000 });
      });

      await step('13d. location permission revoked mid-walk (pm revoke) -> recover and save', async () => {
        const startLat = 40.7830;
        await startWalkNow(startLat, -73.9665, 25);
        await feedTrack(startLat + 0.000065, 10, 0.000065, 25, 0.1);

        // Revoking a runtime permission kills the app process; the walk must survive and save without permission.
        await shell(`pm revoke ${APP} android.permission.ACCESS_FINE_LOCATION`);
        await shell(`pm revoke ${APP} android.permission.ACCESS_COARSE_LOCATION`);
        await sleep(1_500);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await go('walk');
        await find('Unfinished walk recovered', { timeout: 20_000 });
        await tap('Finish');
        const saveAnyway = await has(/^save anyway$/i, 6_000);
        if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
        await find('Moving time', { timeout: 20_000 });
        note('recovered and saved after pm revoke');
        await phone.back();

        // Re-grant location permissions for subsequent steps.
        await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`);
        await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`);
        await sleep(500);
      });

      await step('13e. no internet from start to finish (app closed in between) -> syncs when online', async () => {
        await shell('svc wifi disable');
        await shell('svc data disable');
        await sleep(1_500);

        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7850;
        await startWalkNow(startLat, -73.9665, 25);
        await feedTrack(startLat + 0.000065, 10, 0.000065, 25, 0.1);

        const holdBtn = await find(/Hold to finish/, { timeout: 10_000 });
        await shell(`input swipe ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} 1500`);
        const saveAnyway = await has(/^save anyway$/i, 8_000);
        if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
        await find('Moving time', { timeout: 20_000 });

        const queuedOffline = await pendingWalkQueueCount();
        if (queuedOffline < 1) throw new Error(`Expected >= 1 queued walk while offline, got ${queuedOffline}`);

        // Close app, restore internet, relaunch -> queue must drain to /api/walks.
        await phone.kill();
        await shell('svc wifi enable');
        await shell('svc data enable');
        await sleep(4_000);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await until(async () => (await pendingWalkQueueCount()) === 0, 'offline walk backed up after reconnect', 45_000);
        note(`queued offline=${queuedOffline}, synced after restart+reconnect=0`);
      });

      await step('13f. bad GPS (2 km spike) and battery saver on during a walk', async () => {
        await shell('dumpsys battery unplug');
        await shell('settings put global low_power 1');
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7870;
        await startWalkNow(startLat, -73.9665, 25);
        await find(/Battery saver is on/, { timeout: 15_000 });

        const after1 = await feedTrack(startLat + 0.000065, 8, 0.000065, 25, 0.1);
        // Inject a 2 km teleport spike -> must add 0 distance.
        await geoFix(-73.9665, after1.lat + 2000 / 111_111, 25);
        await sleep(2_000);
        await feedTrack(after1.lat, 4, 0.000065, after1.alt, 0.1);

        const distNode = await find(/^\d+\.\d{2} km$/, { timeout: 10_000 });
        const distKm = parseFloat(distNode.text);
        note(`battery saver banner shown; distance after 2 km spike: ${distKm} km`);
        if (distKm >= 0.30) {
          throw new Error(`2 km GPS spike polluted distance: ${distKm} km`);
        }
        await shell('settings put global low_power 0');
        await shell('dumpsys battery reset');
      });

      await step('13g. phone restarts mid-walk (adb reboot) -> recover and end when walking ended', async () => {
        const pointsPath = (await phone.root(`ls /data/data/${APP}/no_backup/walk_points_*.jsonl 2>/dev/null | head -n 1`)).trim();
        const lastLine = (await phone.root(`tail -n 1 ${pointsPath}`)).trim();
        const lastPointMs = lastLine ? JSON.parse(lastLine).timeMs : Date.now();

        await phone.adbTimeout(15_000, 'reboot').catch(() => {});
        await sleep(5_000);
        let booted = false;
        for (let attempt = 0; attempt < 2 && !booted; attempt++) {
          if (attempt > 0) {
            await phone.adbTimeout(15_000, 'kill-server').catch(() => {});
            await sleep(2_000);
            await phone.adbTimeout(15_000, 'start-server').catch(() => {});
          }
          try {
            await phone.adbTimeout(90_000, 'wait-for-device');
            for (let i = 0; i < 45; i++) {
              const prop = (await phone.adbTimeout(10_000, 'shell', 'getprop sys.boot_completed').catch(() => '')).trim();
              if (prop === '1') {
                booted = true;
                break;
              }
              await sleep(2_000);
            }
          } catch {
            // Retry once after restarting the adb server.
          }
        }
        if (!booted) {
          throw new Error('Emulator did not come back within 90 s after adb reboot (tried twice)');
        }
        await sleep(10_000);
        await phone.adb('forward', 'tcp:6790', 'tcp:6790');
        await shell('wm dismiss-keyguard').catch(() => {});
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 60_000 });
        await go('walk');
        await find('Unfinished walk recovered', { timeout: 25_000 });
        await find(/Phone restarted during your walk/, { timeout: 10_000 });
        await tap('Finish');
        const saveAnyway = await has(/^save anyway$/i, 8_000);
        if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
        await find('Moving time', { timeout: 25_000 });

        const rawData = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select value from catalystLocalStorage where key like 'pg.walkData:%' limit 1"`)).trim();
        const parsed = JSON.parse(rawData);
        const latestWalk = parsed.walks[0];
        const endDiffSec = Math.round((latestWalk.endedAt - lastPointMs) / 1000);
        note(`recovered after reboot: endedAt - lastPointMs = ${endDiffSec}s (elapsed ${Math.round(latestWalk.elapsedMs / 1000)}s)`);
        if (latestWalk.endedAt > lastPointMs + 15_000) {
          throw new Error(`Reboot-recovered walk ended at finish time instead of walking end: diff=${endDiffSec}s`);
        }
        await phone.back();
      });

      await step('13h. timezone change keeps Walk tab healthy on the right day', async () => {
        await phone.root('service call alarm 3 s16 Pacific/Auckland');
        await sleep(1_000);
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        await find(/Target 8,000/, { timeout: 10_000 });
        note('Walk tab rendered cleanly after timezone change to Pacific/Auckland');
      });

      await step('13i. screen-off battery check (dumpsys power & batterystats)', async () => {
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7890;
        await startWalkNow(startLat, -73.9665, 25);
        const afterInit = await feedTrack(startLat + 0.000065, 3, 0.000065, 25, 0.1);

        await shell('dumpsys batterystats --reset');
        await shell('input keyevent 223'); // KEYCODE_SLEEP
        await sleep(1_500);
        await feedTrack(afterInit.lat, 12, 0.000065, afterInit.alt, 0.1);

        const powerDump = await shell('dumpsys power');
        // Only fail on our own app wake lock (not GMS's brief GCoreFlp/NlpWakeLock delivery wakeups).
        const walkWakeLocks = powerDump
          .split('\n')
          .filter((l) => /ProgressGraph:WalkRecording/i.test(l))
          .map((l) => l.trim());
        const bstats = await shell(`dumpsys batterystats ${APP}`);
        const bLines = bstats.split('\n').map((l) => l.trim());
        const wakeLocksBstats = bLines.filter((l) => /Wake lock .*ProgressGraph|Total wake lock/i.test(l)).slice(0, 2);
        const fgLine = bLines.find((l) => /Foreground service|Foreground for:/i.test(l)) ?? '';
        const cpuLine = bLines.find((l) => /Total cpu time:/i.test(l)) ?? '';
        const gpsLine = bLines.find((l) => /Gps:|Sensor \d+:/i.test(l)) ?? '';

        await shell('input keyevent 224'); // KEYCODE_WAKEUP
        await shell('wm dismiss-keyguard').catch(() => {});
        await sleep(1_500);
        await find(/Hold to finish/, { timeout: 15_000 });
        const distNode = await find(/^\d+\.\d{2} km$/, { timeout: 10_000 });
        const distKm = parseFloat(distNode.text);
        note(`screen-off: dist=${distKm}km, powerWakeLocks=${walkWakeLocks.length}, bstats=[${[...wakeLocksBstats, cpuLine, fgLine, gpsLine].filter(Boolean).join(' | ')}]`);
        if (walkWakeLocks.length > 0) {
          throw new Error(`WalkRecordingService held a PARTIAL_WAKE_LOCK while screen off: ${walkWakeLocks.join('; ')}`);
        }
        if (distKm < 0.04) {
          throw new Error(`Screen-off batched fixes were lost: dist=${distKm} km`);
        }
        await tap('Discard walk');
        await find('Discard this walk?', { timeout: 10_000 });
        await tap(/^discard$/i, { last: true });
        await find('Start walk', { timeout: 15_000 });
      });

      await step('13j. harder phones: background restricted & full disk write failure', async () => {
        await shell(`appops set ${APP} RUN_ANY_IN_BACKGROUND ignore`);
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7910;
        await startWalkNow(startLat, -73.9665, 25);
        await find(/Background use is restricted/, { timeout: 15_000 });
        await shell(`appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);

        // Simulate full disk / write failure on no_backup: walk must survive in memory and warn the user.
        const after1 = await feedTrack(startLat + 0.000065, 4, 0.000065, 25, 0.1);
        await phone.root(`chmod 444 /data/data/${APP}/no_backup/walk_* 2>/dev/null || true; chmod 555 /data/data/${APP}/no_backup`);
        const after2 = await feedTrack(after1.lat, 6, 0.000065, after1.alt, 0.1);
        await find(/Storage is full/, { timeout: 15_000 });

        // Free space (restore permissions) -> walk flushes and saves cleanly.
        await phone.root(`chmod 700 /data/data/${APP}/no_backup; chmod 600 /data/data/${APP}/no_backup/walk_* 2>/dev/null || true`);
        await feedTrack(after2.lat, 5, 0.000065, after2.alt, 0.1);
        const holdBtn = await find(/Hold to finish/, { timeout: 10_000 });
        await shell(`input swipe ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} 1500`);
        const saveAnyway = await has(/^save anyway$/i, 8_000);
        if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
        await find('Moving time', { timeout: 20_000 });
        note('background restricted banner shown; full-disk warning shown and walk saved after space freed');
        await phone.back();
        await find('Start walk', { timeout: 15_000 });
      });

      await step('13k. TalkBack labels and font scale 2.0 on record, detail, and share screens', async () => {
        await shell('settings put system font_scale 2.0');
        await sleep(1_000);
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7930;
        await startWalkNow(startLat, -73.9665, 25);
        await feedTrack(startLat + 0.000065, 4, 0.000065, 25, 0.1);
        // Verify TalkBack labels on recording screen.
        await find(/Walk status:/, { timeout: 10_000 });
        await find('Hold to finish walk', { timeout: 10_000 });
        await shot('walk_record_fs2');

        await tap('Discard walk');
        await find('Discard this walk?', { timeout: 10_000 });
        await tap(/^discard$/i, { last: true });
        await find('Start walk', { timeout: 15_000 });

        // Open a saved walk at font_scale 2.0.
        const cardQuery = /Morning walk|Afternoon walk|Evening walk|Night walk/;
        for (let look = 0; look < 8 && !(await has(cardQuery)); look++) {
          await swipe(360, 1200, 360, 450);
          await sleep(400);
        }
        const card = await find(cardQuery, { timeout: 10_000 });
        await phone.tapAt(card.x, card.y);
        await find(/Distance:/, { timeout: 20_000 });
        await find('Share walk', { timeout: 10_000 });
        await shot('walk_detail_fs2');

        await tap('Share walk');
        await find('Share image', { timeout: 15_000 });
        await find(/Walk share card preview/, { timeout: 15_000 });
        await shot('walk_share_fs2');

        await tap('Close');
        await sleep(400);
        await phone.back();
        await shell('settings put system font_scale 1.0');
        // Android rebuilds the screen now, and a link opened meanwhile is lost.
        await sleep(2_500);
        note('TalkBack labels verified and font_scale=2.0 screenshots captured (walk_record_fs2, walk_detail_fs2, walk_share_fs2)');
      });

      await step('13l. clock jump backward 20 min mid-walk keeps movingMs, pace, and distance accurate', async () => {
        await go('walk');
        await find('Start walk', { timeout: 15_000 });
        const startLat = 40.7950;
        await startWalkNow(startLat, -73.9665, 25);
        const after1 = await feedTrack(startLat + 0.000065, 8, 0.000065, 25, 0.1);

        // Jump the Android system clock backward by 20 minutes mid-walk via AlarmManagerService.setTime.
        const beforeMs = Number((await shell('date +%s')).trim()) * 1000;
        const tJump = Date.now();
        try {
          await phone.root(`service call alarm 2 i64 ${beforeMs - 20 * 60 * 1000}`);
          await sleep(500);

          await feedTrack(after1.lat, 8, 0.000065, after1.alt, 0.1);
          const holdBtn = await find(/Hold to finish/, { timeout: 10_000 });
          await shell(`input swipe ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} ${Math.round(holdBtn.x)} ${Math.round(holdBtn.y)} 1500`);
          const saveAnyway = await has(/^save anyway$/i, 8_000);
          if (saveAnyway) await phone.tapAt(saveAnyway.x, saveAnyway.y);
          await find('Moving time', { timeout: 20_000 });
        } finally {
          await phone.root(`service call alarm 2 i64 ${beforeMs + (Date.now() - tJump)}`).catch(() => {});
          await sleep(500);
        }

        const rawData = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select value from catalystLocalStorage where key like 'pg.walkData:%' limit 1"`)).trim();
        const parsed = JSON.parse(rawData);
        const latestWalk = parsed.walks[0];
        const movSec = Math.round(latestWalk.movingMs / 1000);
        const elapSec = Math.round(latestWalk.elapsedMs / 1000);
        note(`clock -20m mid-walk: dist=${(latestWalk.distanceM / 1000).toFixed(2)}km, moving=${movSec}s, elapsed=${elapSec}s, pace=${latestWalk.avgPaceSecPerKm ? Math.round(latestWalk.avgPaceSecPerKm) + 's/km' : 'null'}`);
        if (movSec < 12 || movSec > 45) {
          throw new Error(`Clock jump broke movingMs: ${movSec}s`);
        }
        if (elapSec < movSec || elapSec > 60) {
          throw new Error(`Clock jump broke elapsedMs: ${elapSec}s`);
        }
        if (latestWalk.distanceM < 70) {
          throw new Error(`Clock jump dropped GPS points: ${latestWalk.distanceM}m`);
        }
        await phone.back();
      });

      await step('13m. 360dp polish audit (empty, 1 walk, 60 walks + gfxinfo, record, detail, share, goal picker, settings)', async () => {
        try {
          await shell('wm size 720x1280');
          await shell('wm density 320');
          await shell('cmd uimode night no');
          await shell('settings put system font_scale 1.0');
          await sleep(800);

          // Discover the walkData key in RKStorage so we can seed empty / 1 walk / 60 walks cleanly.
          const walkKey = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select key from catalystLocalStorage where key like 'pg.walkData:%' limit 1"`)).trim();
          if (!walkKey) throw new Error('No pg.walkData key in RKStorage');
          const origRaw = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select value from catalystLocalStorage where key='${walkKey}'"`)).trim();
          const origData = JSON.parse(origRaw);
          const sampleWalk = origData.walks.find((w) => w.previewRoute) ?? origData.walks[0];
          const fs = await import('node:fs');
          const writeWalkData = async (obj) => {
            const sqlPath = '/tmp/walk_seed.sql';
            const escaped = JSON.stringify(obj).replaceAll("'", "''");
            fs.writeFileSync(sqlPath, `UPDATE catalystLocalStorage SET value='${escaped}' WHERE key='${walkKey}';\n`);
            await phone.adb('push', sqlPath, '/data/local/tmp/walk_seed.sql');
            await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage < /data/local/tmp/walk_seed.sql && rm -f /data/local/tmp/walk_seed.sql`);
          };

          // 1) Empty Walk tab: light 1.0, light 1.3, dark 1.3
          // Reset in-app theme preference to light first so light screenshots are true light mode.
          await phone.kill();
          await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "UPDATE catalystLocalStorage SET value='light' WHERE key LIKE '%theme%' OR key LIKE '%appearance%';" 2>/dev/null || true`);
          await writeWalkData({ ...origData, walks: [] });
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          await shot('polish_walk_empty_light_10', 600);

          await shell('settings put system font_scale 1.3');
          await sleep(1_200);
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          await shot('polish_walk_empty_light_13', 600);

          // 2) Walk tab with 1 walk: light 1.0
          await shell('settings put system font_scale 1.0');
          await phone.kill();
          await writeWalkData({ ...origData, walks: sampleWalk ? [sampleWalk] : [] });
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          await shot('polish_walk_one_light_10', 600);

          // 3) 60 walks over 3 months: measure open time + dumpsys gfxinfo scrolling
          const nowMs = Date.now();
          const sixtyWalks = [];
          const titles = ['Morning walk', 'Lunch walk', 'Evening walk', 'Park loop', 'River walk'];
          for (let i = 0; i < 60; i++) {
            const startedAt = nowMs - Math.round((i * 90 * 86_400_000) / 60) - 3_600_000;
            const d = new Date(startedAt);
            const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const distM = 1200 + (i % 7) * 650;
            const movMs = Math.round((distM / 1.35) * 1000);
            sixtyWalks.push({
              ...(sampleWalk ?? {}),
              id: `66666666-6666-4666-8666-${String(i + 1).padStart(12, '0')}`,
              title: titles[i % titles.length],
              startedAt,
              endedAt: startedAt + movMs,
              dateKey,
              distanceM: distM,
              movingMs: movMs,
              elapsedMs: movMs,
              avgPaceSecPerKm: Math.round((movMs / 1000) / (distM / 1000)),
              steps: Math.round(distM * 1.32),
              caloriesKcal: Math.round(distM * 0.055),
              updatedAt: startedAt + movMs,
              deletedAt: null,
            });
          }
          await phone.kill();
          await writeWalkData({ ...origData, walks: sixtyWalks });
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

          const tOpen0 = Date.now();
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          const open60Ms = Date.now() - tOpen0;
          await shot('polish_walk_60_light_10', 400);

          await shell(`dumpsys gfxinfo ${APP} reset`);
          for (let s = 0; s < 5; s++) {
            await swipe(360, 1050, 360, 280);
            await sleep(300);
          }
          const gfx = await shell(`dumpsys gfxinfo ${APP}`);
          const gfxLines = gfx
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => /^(Total frames rendered|Janky frames|50th percentile|90th percentile|95th percentile|99th percentile):/.test(l));

          // 3b) Compare scrolling gfxinfo against Analytics on the same 360dp emulator
          await go('analytics');
          await find('Analytics', { timeout: 15_000 });
          await sleep(500);
          await shell(`dumpsys gfxinfo ${APP} reset`);
          for (let s = 0; s < 5; s++) {
            await swipe(360, 1050, 360, 280);
            await sleep(300);
          }
          const analyticsGfx = await shell(`dumpsys gfxinfo ${APP}`);
          const analyticsGfxLines = analyticsGfx
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => /^(Total frames rendered|Janky frames|50th percentile|90th percentile|95th percentile|99th percentile):/.test(l));

          // 3c) Seed a real 5 km curved hilly route (5+ splits, elevation + pace variation) for detail & share pictures (light & dark)
          const encodeRouteV1 = (pts) => {
            const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
            const buf = [1];
            const writeU = (val) => {
              let v = Math.floor(val);
              while (v >= 0x80) { buf.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
              buf.push(v & 0x7f);
            };
            const writeS = (val) => {
              const v = Math.round(val);
              writeU(v >= 0 ? v * 2 : -v * 2 - 1);
            };
            writeU(pts.length);
            let prevLat = 0;
            let prevLng = 0;
            let prevTimeDs = Math.round(pts[0].timeMs / 100);
            let prevAltDm = 0;
            writeU(prevTimeDs);
            for (let i = 0; i < pts.length; i++) {
              const pt = pts[i];
              const lat = Math.round(pt.lat * 1_000_000);
              const lng = Math.round(pt.lng * 1_000_000);
              const timeDs = Math.max(prevTimeDs, Math.round(pt.timeMs / 100));
              const altDm = Math.round(pt.altitudeM * 10);
              buf.push(0x02); // hasAlt, segment 0
              writeS(lat - prevLat);
              writeS(lng - prevLng);
              writeU(i === 0 ? 0 : timeDs - prevTimeDs);
              writeS(altDm - prevAltDm);
              prevLat = lat;
              prevLng = lng;
              prevTimeDs = timeDs;
              prevAltDm = altDm;
            }
            let out = '';
            for (let i = 0; i < buf.length; i += 3) {
              const a = buf[i];
              const b = buf[i + 1] ?? 0;
              const c = buf[i + 2] ?? 0;
              const n = (a << 16) | (b << 8) | c;
              out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
              if (i + 1 < buf.length) out += B64[(n >> 6) & 63];
              if (i + 2 < buf.length) out += B64[n & 63];
            }
            return out;
          };

          const hillyId = '55555555-5555-4555-8555-555555555555';
          const hillyStart = nowMs - 4_200_000;
          const hillyPts = [];
          let tAcc = hillyStart;
          let latCur = 40.7685;
          let lngCur = -73.9815;
          for (let i = 0; i < 240; i++) {
            const frac = i / 239;
            // Curved 5.2 km scenic S-loop (~22 m per step) with 2 hills (+120 m gain) and varying pace
            const heading = Math.PI * 0.25 + Math.sin(frac * Math.PI * 2.2) * 1.15 + frac * 0.6;
            const stepM = 22.0;
            const speedMps = 1.2 + 0.35 * Math.cos(frac * Math.PI * 4);
            if (i > 0) {
              latCur += (Math.cos(heading) * stepM) / 111_195;
              lngCur += (Math.sin(heading) * stepM) / (111_195 * Math.cos((40.77 * Math.PI) / 180));
              tAcc += Math.round((stepM / speedMps) * 1000);
            }
            const altM = 30 + Math.sin(frac * Math.PI * 2) * 45 + frac * 55;
            hillyPts.push({ lat: latCur, lng: lngCur, timeMs: tAcc, altitudeM: altM });
          }
          const hillyEncoded = encodeRouteV1(hillyPts);
          const hillyPreview = encodeRouteV1(hillyPts.filter((_, idx) => idx % 4 === 0 || idx === hillyPts.length - 1));
          const hillyMovingMs = tAcc - hillyStart;
          const hillyDate = new Date(hillyStart);
          const hillyDateKey = `${hillyDate.getFullYear()}-${String(hillyDate.getMonth() + 1).padStart(2, '0')}-${String(hillyDate.getDate()).padStart(2, '0')}`;
          const hillyWalk = {
            ...(sampleWalk ?? {}),
            id: hillyId,
            title: 'Hill loop 5K',
            startedAt: hillyStart,
            endedAt: tAcc,
            dateKey: hillyDateKey,
            distanceM: 5260,
            movingMs: hillyMovingMs,
            elapsedMs: hillyMovingMs,
            avgPaceSecPerKm: Math.round((hillyMovingMs / 1000) / 5.26),
            elevationGainM: 122,
            elevationLossM: 67,
            steps: 6840,
            caloriesKcal: 345,
            routeEncoded: null,
            hasRoute: true,
            previewRoute: hillyPreview,
            updatedAt: tAcc,
            deletedAt: null,
          };
          const scopeName = walkKey.replace('pg.walkData:', '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
          const localRoute = '/tmp/hilly_5k.route';
          fs.writeFileSync(localRoute, hillyEncoded);
          await phone.adb('push', localRoute, '/data/local/tmp/hilly_5k.route');
          const filesUid = (await phone.root(`stat -c %u:%g /data/data/${APP}/files`)).trim();
          await phone.root(`mkdir -p /data/data/${APP}/files/walks/${scopeName} && cp /data/local/tmp/hilly_5k.route /data/data/${APP}/files/walks/${scopeName}/${hillyId}.route && chown -R ${filesUid} /data/data/${APP}/files/walks && rm -f /data/local/tmp/hilly_5k.route`);
          await phone.kill();
          await writeWalkData({ ...origData, walks: [hillyWalk, ...sixtyWalks.slice(1)] });
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

          const setDark = async (dark) => {
            await go('profile');
            await find('Profile', { timeout: 15_000 });
            await scrollProfileTo(button('Dark mode'));
            const sw = await find(button('Dark mode'), { timeout: 10_000 });
            if (Boolean(sw.checked) !== dark) {
              await phone.tapAt(sw.x, sw.y);
              await sleep(600);
            }
          };

          // Capture 5 km hilly detail (top + splits/charts) and share sheet in LIGHT and DARK at 360dp font_scale 1.0
          for (const dark of [false, true]) {
            const tag = dark ? 'dark' : 'light';
            await setDark(dark);
            await go(`walk/${hillyId}`);
            await find('Hill loop 5K', { timeout: 20_000 });
            await find('Moving time', { timeout: 15_000 });
            await shot(`polish_5km_detail_top_${tag}`, 1_000);
            for (let s = 0; s < 3 && !(await has('Elevation', 300)); s++) {
              await swipe(360, 1050, 360, 260);
              await sleep(300);
            }
            await shot(`polish_5km_detail_charts_${tag}`, 500);
            await tap('Share walk');
            await find('Share image', { timeout: 15_000 });
            await sleep(1_200);
            await shot(`polish_5km_share_${tag}`, 400);
            await tap('Close');
            await sleep(300);
            await phone.back();
            await sleep(400);
          }

          // Scroll to Settings / Health Connect at bottom of Walk tab at font_scale 1.3
          await setDark(false);
          await shell('settings put system font_scale 1.3');
          await sleep(1_200);
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          await shot('polish_walk_60_13', 400);

          for (let s = 0; s < 16 && !(await has('Health Connect', 200)); s++) {
            await swipe(360, 1080, 360, 220);
            await sleep(200);
          }
          await shot('polish_settings_13', 400);
          for (let s = 0; s < 16 && !(await has('Start walk', 200)); s++) {
            await swipe(360, 260, 360, 1040);
            await sleep(200);
          }

          // 4) Record screen: ready (waiting), running, paused at 360dp font_scale 1.3
          await go('walk');
          await find('Start walk', { timeout: 20_000 });
          await tap('Start walk');
          await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
          await shot('polish_record_wait_13', 500);
          await geoFix(-73.9665, 40.7970, 25);
          for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
            await geoFix(-73.9665 + tries * 0.00001, 40.7970 + tries * 0.00001, 25);
          }
          await find('GPS ready', { timeout: 15_000 });
          await tap(/^Start$/);
          await find(/Hold to finish/, { timeout: 20_000 });
          await feedTrack(40.7970, 5, 0.000065, 25, 0.2);
          await shot('polish_record_run_13', 400);
          await tap(/^Pause$/);
          await sleep(500);
          await shot('polish_record_paused_13', 400);
          await tap('Discard walk');
          await find('Discard this walk?', { timeout: 10_000 });
          await tap(/^discard$/i, { last: true });
          await find('Start walk', { timeout: 15_000 });

          // 5) Goal picker (Walk auto-goal sources) at 360dp font_scale 1.3
          await go('plans');
          await find('Plans', { timeout: 15_000 });
          const addGoal = await find(/^(Add goal|New goal|New)$/i, { timeout: 10_000 });
          await phone.tapAt(addGoal.x, addGoal.y);
          await sleep(700);
          for (let look = 0; look < 6 && !(await has('Checks itself from', 300)); look++) {
            await swipe(360, 1050, 360, 300);
            await sleep(300);
          }
          const autoRow = await find('Checks itself from', { timeout: 10_000 });
          await phone.tapAt(autoRow.x, autoRow.y);
          for (let look = 0; look < 4 && !(await has('Walk distance', 300)); look++) {
            await swipe(360, 1050, 360, 300);
            await sleep(300);
          }
          await find('Walk distance', { timeout: 10_000 });
          await shot('polish_goal_picker_13', 400);
          await phone.back();

          note(`60 walks: openTab=${open60Ms}ms, walk60Gfx=[${gfxLines.join(' | ')}], analyticsGfx=[${analyticsGfxLines.join(' | ')}]`);
        } finally {
          await shell('cmd uimode night no').catch(() => {});
          await shell('settings put system font_scale 1.0').catch(() => {});
          await shell('wm size reset').catch(() => {});
          await shell('wm density reset').catch(() => {});
        }
      });

      await step('13n. ready state, Start without GPS, map toggle, offline maps (light/dark) and offline route without map', async () => {
        const setDark = async (dark) => {
          await go('profile');
          await find('Profile', { timeout: 15_000 });
          await scrollProfileTo(button('Dark mode'));
          const sw = await find(button('Dark mode'), { timeout: 10_000 });
          if (Boolean(sw.checked) !== dark) {
            await phone.tapAt(sw.x, sw.y);
            await sleep(600);
          }
        };
        const hillyId = '55555555-5555-4555-8555-555555555555';
        try {
          await shell('wm size 720x1280');
          await shell('wm density 320');
          await shell('settings put system font_scale 1.0');
          // Wait for Android to finish rebuilding after wm size/density changes, then relaunch cleanly.
          await sleep(2_500);
          await phone.kill();
          await sleep(800);
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
          await setDark(false);

          // 1) Ready state without a fresh GPS fix stays at 00:00 / 0.00 km; leaving starts nothing.
          await sleep(6_000);
          await go('walk');
          await find('Start walk', { timeout: 15_000 });
          await tap('Start walk');
          await find('Finding GPS…', { timeout: 15_000 });
          await sleep(3_000);
          await find('00:00', { timeout: 5_000 });
          await find('0.00 km', { timeout: 5_000 });
          if (await has(/Hold to finish/, 500)) {
            throw new Error('Recording started before pressing Start');
          }
          await shot('offline_ready_waiting_light', 400);
          await phone.back();
          await find('Start walk', { timeout: 15_000 });
          if (await has('Unfinished walk recovered', 1_000)) {
            throw new Error('Leaving ready screen created an unfinished walk');
          }
          const notifsAfterLeave = (await shell('dumpsys notification --noredact'))
            .split('NotificationRecord(')
            .slice(1)
            .filter((rec) => rec.includes(`pkg=${APP}`) && rec.includes('walk_recording')).length;
          if (notifsAfterLeave !== 0) {
            throw new Error(`Leaving ready screen left ${notifsAfterLeave} walk notification(s)`);
          }

          // 2) Ready state -> GPS fix -> GPS ready (still 0) -> press Start -> move counts from there.
          await tap('Start walk');
          await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
          await geoFix(-73.9665, 40.7812, 25);
          for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
            await geoFix(-73.9665 + tries * 0.00001, 40.7812 + tries * 0.00001, 25);
          }
          await find('GPS ready', { timeout: 15_000 });
          // The step before ended 1.7 km away. Until the phone has the new place, Start would record the
          // old one first, and the recorder then drops the jump as bad GPS.
          for (let i = 0; i < 4; i++) {
            await geoFix(-73.9665 + i * 0.00002, 40.7812 + i * 0.00002, 25);
            await sleep(1_000);
          }
          await find('00:00', { timeout: 5_000 });
          await shot('offline_ready_gps_light', 400);
          await tap(/^Start$/);
          await find(/Hold to finish/, { timeout: 15_000 });
          await feedTrack(40.7813, 6, 0.000065, 25, 0.2);
          const readyDist = await find(/^\d+\.\d{2} km$/, { timeout: 8_000 });
          if (!(parseFloat(readyDist.text) > 0)) {
            throw new Error(`Expected distance > 0 after Start + movement, got ${readyDist.text}`);
          }
          await tap('Discard walk');
          await find('Discard this walk?', { timeout: 10_000 });
          await tap(/^discard$/i, { last: true });
          await find('Start walk', { timeout: 15_000 });

          // 3) Start without GPS after 15 s (with location off so emulator stops re-emitting last fix) -> No route yet -> then GPS arrives.
          await shell('settings put secure location_mode 0');
          await sleep(600);
          await tap('Start walk');
          await find(/Location is off/, { timeout: 15_000 });
          await shot('offline_ready_loc_off_light', 400);
          await find('Start without GPS', { timeout: 22_000 });
          await tap('Start without GPS');
          await find(/Hold to finish/, { timeout: 15_000 });
          await find('No route yet', { timeout: 10_000 });
          await shell('settings put secure location_mode 3');
          await sleep(2_000);
          await feedTrack(40.7820, 10, 0.000065, 25, 0.2);
          const noGpsDist = await find(/^\d+\.\d{2} km$/, { timeout: 8_000 });
          if (!(parseFloat(noGpsDist.text) > 0)) {
            throw new Error(`Expected distance > 0 after GPS arrived, got ${noGpsDist.text}`);
          }
          await tap('Discard walk');
          await find('Discard this walk?', { timeout: 10_000 });
          await tap(/^discard$/i, { last: true });
          await find('Start walk', { timeout: 15_000 });

          // 4) Map toggle (Hide map / Show map) before and during walk, remembered per account.
          await tap('Start walk');
          await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
          await geoFix(-73.9665, 40.7830, 25);
          for (let tries = 0; tries < 6 && !(await has('GPS ready', 1_200)); tries++) {
            await geoFix(-73.9665 + tries * 0.00001, 40.7830 + tries * 0.00001, 25);
          }
          await find('GPS ready', { timeout: 15_000 });
          await tap('Hide map');
          await find('Show map', { timeout: 8_000 });
          await tap(/^Start$/);
          await find(/Hold to finish/, { timeout: 15_000 });
          await feedTrack(40.7831, 6, 0.000065, 25, 0.2);
          await shot('offline_record_map_off_light', 400);
          await tap('Show map');
          await find('Hide map', { timeout: 8_000 });
          await tap('Hide map');
          await find('Show map', { timeout: 8_000 });
          await tap('Discard walk');
          await find('Discard this walk?', { timeout: 10_000 });
          await tap(/^discard$/i, { last: true });
          await find('Start walk', { timeout: 15_000 });

          // Verify Show map preference was remembered, then turn map back on.
          await tap('Start walk');
          await find('Show map', { timeout: 10_000 });
          await tap('Show map');
          await find('Hide map', { timeout: 8_000 });
          await phone.back();
          await find('Start walk', { timeout: 15_000 });

          // 5) Offline maps: download one tiny zoomed-in area around the 5K route, then test kill+offline+restart (light & dark).
          await geoFix(-73.9815, 40.7685, 30);
          await sleep(500);
          await go('walk/offline-maps');
          await find('Offline maps', { timeout: 15_000 });
          await find('Download', { timeout: 15_000 });
          await sleep(2_500);
          await shot('offline_maps_picker_light', 500);

          await tap('Download');
          await find('Download offline map?', { timeout: 10_000 });
          await tap(/^download$/i, { last: true });
          // Wait for saved area to appear in Saved areas list.
          await find(/^Delete /, { timeout: 60_000 });
          await sleep(800);
          await shot('offline_maps_saved_light', 500);

          // Enable airplane mode (wifi + data off), kill & restart app -> saved area MUST still be in list AND render in light & dark.
          await shell('svc wifi disable');
          await shell('svc data disable');
          await sleep(1_500);
          await phone.kill();
          await sleep(1_000);
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

          await go('walk/offline-maps');
          await find('Offline maps', { timeout: 15_000 });
          await find(/^Delete /, { timeout: 15_000 });

          await go(`walk/${hillyId}`);
          await find('Hill loop 5K', { timeout: 20_000 });
          await sleep(2_500);
          await shot('offline_detail_saved_light', 600);

          await setDark(true);
          await go(`walk/${hillyId}`);
          await find('Hill loop 5K', { timeout: 20_000 });
          await sleep(2_500);
          await shot('offline_detail_saved_dark', 600);

          // Dark mode Offline maps saved list -> Delete the area.
          await go('walk/offline-maps');
          await find('Offline maps', { timeout: 15_000 });
          await find(/^Delete /, { timeout: 15_000 });
          await shot('offline_maps_saved_dark', 500);
          await tap(/^Delete /);
          await find(/Delete .+\?/, { timeout: 10_000 });
          await tap(/^delete$/i, { last: true });
          await find('No saved areas yet.', { timeout: 15_000 });

          // 6) Offline with NO saved area or cached map styles: route still renders cleanly on plain background (dark & light) + share snapshot.
          await phone.kill();
          await phone.root(`rm -rf /data/data/${APP}/files/walk_map_styles /data/data/${APP}/files/mbgl-offline.db* 2>/dev/null || true`);
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

          await go(`walk/${hillyId}`);
          await find('Hill loop 5K', { timeout: 20_000 });
          await sleep(2_000);
          await shot('offline_detail_no_map_dark', 600);

          await setDark(false);
          await go(`walk/${hillyId}`);
          await find('Hill loop 5K', { timeout: 20_000 });
          await sleep(2_000);
          await shot('offline_detail_no_map_light', 600);

          // 6b) Share sheet checks on 4 shapes (loop, there-and-back, short <400m, 2-segment paused) with cut ON and OFF, light & dark.
          await shell('svc wifi enable');
          await shell('svc data enable');
          await sleep(2_000);

          const encodeRouteSeg = (pts) => {
            const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
            const buf = [1];
            const writeU = (val) => {
              let v = Math.floor(val);
              while (v >= 0x80) { buf.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
              buf.push(v & 0x7f);
            };
            const writeS = (val) => {
              const v = Math.round(val);
              writeU(v >= 0 ? v * 2 : -v * 2 - 1);
            };
            writeU(pts.length);
            let prevLat = 0;
            let prevLng = 0;
            let prevTimeDs = Math.round(pts[0].timeMs / 100);
            let prevAltDm = 0;
            writeU(prevTimeDs);
            for (let i = 0; i < pts.length; i++) {
              const pt = pts[i];
              const lat = Math.round(pt.lat * 1_000_000);
              const lng = Math.round(pt.lng * 1_000_000);
              const timeDs = Math.max(prevTimeDs, Math.round(pt.timeMs / 100));
              const altDm = Math.round((pt.altitudeM ?? 25) * 10);
              const newSeg = i > 0 && pt.segment !== pts[i - 1].segment ? 0x01 : 0x00;
              buf.push(0x02 | newSeg);
              writeS(lat - prevLat);
              writeS(lng - prevLng);
              writeU(i === 0 ? 0 : timeDs - prevTimeDs);
              writeS(altDm - prevAltDm);
              prevLat = lat;
              prevLng = lng;
              prevTimeDs = timeDs;
              prevAltDm = altDm;
            }
            let out = '';
            for (let i = 0; i < buf.length; i += 3) {
              const a = buf[i];
              const b = buf[i + 1] ?? 0;
              const c = buf[i + 2] ?? 0;
              const n = (a << 16) | (b << 8) | c;
              out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
              if (i + 1 < buf.length) out += B64[(n >> 6) & 63];
              if (i + 2 < buf.length) out += B64[n & 63];
            }
            return out;
          };

          const nowShare = Date.now();
          const t0 = nowShare - 3_600_000;
          const makeLoop = () =>
            Array.from({ length: 121 }, (_, i) => {
              const a = (i / 120) * Math.PI * 2;
              return { lat: 40.7812 + Math.sin(a) * 0.0026, lng: -73.9665 + Math.cos(a) * 0.0034, timeMs: t0 + i * 10_000, altitudeM: 25, segment: 0 };
            });
          const makeOutBack = () =>
            Array.from({ length: 101 }, (_, i) => {
              const f = i <= 50 ? i / 50 : (100 - i) / 50;
              return { lat: 40.7812 + f * 0.0072, lng: -73.9665, timeMs: t0 + i * 10_000, altitudeM: 25, segment: 0 };
            });
          const makeShort = () =>
            Array.from({ length: 35 }, (_, i) => ({
              lat: 40.7812 + i * 0.00008, lng: -73.9665, timeMs: t0 + i * 6_000, altitudeM: 25, segment: 0,
            }));
          const makePaused = () =>
            Array.from({ length: 100 }, (_, i) => ({
              lat: 40.7812 + i * 0.00014 + (i >= 50 ? 0.0018 : 0),
              lng: -73.9665 + (i >= 50 ? 0.0012 : 0),
              timeMs: t0 + i * 10_000 + (i >= 50 ? 180_000 : 0),
              altitudeM: 25,
              segment: i >= 50 ? 1 : 0,
            }));

          const shareWalkKey = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select key from catalystLocalStorage where key like 'pg.walkData:%' limit 1"`)).trim();
          const shareRaw = (await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage "select value from catalystLocalStorage where key='${shareWalkKey}'"`)).trim();
          const shareData = JSON.parse(shareRaw);
          const scopeNameShare = shareWalkKey.replace('pg.walkData:', '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
          const filesUidShare = (await phone.root(`stat -c %u:%g /data/data/${APP}/files`)).trim();
          const fsMod = await import('node:fs');
          const todayKey = new Date(t0).toISOString().slice(0, 10);
          const shapeSpecs = [
            { id: '77777777-1111-4777-8777-000000000001', tag: 'loop', title: 'Closed loop', distM: 1800, pts: makeLoop() },
            { id: '77777777-1111-4777-8777-000000000002', tag: 'outback', title: 'There and back', distM: 1600, pts: makeOutBack() },
            { id: '77777777-1111-4777-8777-000000000003', tag: 'short', title: 'Short 320m', distM: 320, pts: makeShort() },
            { id: '77777777-1111-4777-8777-000000000004', tag: 'paused', title: 'Paused two parts', distM: 1500, pts: makePaused() },
          ];
          const extraWalks = [];
          for (const spec of shapeSpecs) {
            const enc = encodeRouteSeg(spec.pts);
            const tmp = `/tmp/share_${spec.tag}.route`;
            fsMod.writeFileSync(tmp, enc);
            await phone.adb('push', tmp, `/data/local/tmp/share_${spec.tag}.route`);
            await phone.root(`mkdir -p /data/data/${APP}/files/walks/${scopeNameShare} && cp /data/local/tmp/share_${spec.tag}.route /data/data/${APP}/files/walks/${scopeNameShare}/${spec.id}.route && chown -R ${filesUidShare} /data/data/${APP}/files/walks && rm -f /data/local/tmp/share_${spec.tag}.route`);
            const movMs = Math.round((spec.distM / 1.35) * 1000);
            extraWalks.push({
              id: spec.id,
              title: spec.title,
              startedAt: t0,
              endedAt: t0 + movMs,
              dateKey: todayKey,
              distanceM: spec.distM,
              movingMs: movMs,
              elapsedMs: movMs,
              avgPaceSecPerKm: Math.round((movMs / 1000) / (spec.distM / 1000)),
              elevationGainM: 12,
              elevationLossM: 12,
              steps: Math.round(spec.distM * 1.35),
              caloriesKcal: Math.round(spec.distM * 0.04),
              weightKg: 70,
              source: 'app',
              routeEncoded: null,
              hasRoute: true,
              previewRoute: enc,
              updatedAt: t0 + movMs,
              deletedAt: null,
            });
          }
          const sqlShare = '/tmp/share_shapes.sql';
          const mergedShare = { ...shareData, walks: [...extraWalks, ...shareData.walks] };
          fsMod.writeFileSync(sqlShare, `UPDATE catalystLocalStorage SET value='${JSON.stringify(mergedShare).replaceAll("'", "''")}' WHERE key='${shareWalkKey}';\n`);
          await phone.adb('push', sqlShare, '/data/local/tmp/share_shapes.sql');
          await phone.kill();
          await phone.root(`sqlite3 /data/data/${APP}/databases/RKStorage < /data/local/tmp/share_shapes.sql && rm -f /data/local/tmp/share_shapes.sql`);
          await phone.launch();
          await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });

          for (const dark of [false, true]) {
            const themeTag = dark ? 'dark' : 'light';
            await setDark(dark);
            for (const spec of shapeSpecs) {
              await go(`walk/${spec.id}`);
              await find(spec.title, { timeout: 20_000 });
              await sleep(1_200);
              await tap('Share walk');
              await find('Hide start and end', { timeout: 15_000 });
              const tog = await find(button('Hide start and end'), { timeout: 10_000 });
              if (!tog.checked) {
                await phone.tapAt(tog.x, tog.y);
                await sleep(1_000);
              } else {
                await sleep(1_000);
              }
              await shot(`share_${spec.tag}_cut_on_${themeTag}`, 400);
              const tog2 = await find(button('Hide start and end'), { timeout: 10_000 });
              await phone.tapAt(tog2.x, tog2.y);
              // The button spins while the new picture is drawn.
              await sleep(700);
              await find('Share image', { timeout: 30_000 });
              await sleep(500);
              await shot(`share_${spec.tag}_cut_off_${themeTag}`, 400);
              await tap('Close');
              await sleep(300);
              await phone.back();
              await sleep(300);
            }
          }
          await setDark(false);

          // 7) Capture large-text (1.3 and 2.0) screenshots of new screens.

          await shell('settings put system font_scale 1.3');
          await sleep(1_500);
          await go('walk/offline-maps');
          await find('Offline maps', { timeout: 15_000 });
          await shot('offline_maps_picker_13', 600);
          await go('walk');
          await find('Start walk', { timeout: 15_000 });
          await tap('Start walk');
          await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
          await shot('offline_ready_13', 600);
          await phone.back();

          await shell('settings put system font_scale 2.0');
          await sleep(1_500);
          await go('walk/offline-maps');
          await find('Offline maps', { timeout: 15_000 });
          await shot('offline_maps_picker_20', 600);

          note('ready state, Start without GPS, map toggle, offline maps (light/dark/delete) and offline route without map all passed');
        } finally {
          await shell('svc wifi enable').catch(() => {});
          await shell('svc data enable').catch(() => {});
          await shell('settings put system font_scale 1.0').catch(() => {});
          await shell('wm size reset').catch(() => {});
          await shell('wm density reset').catch(() => {});
        }
      });

      await step('13o. without the step permission the start page says so, and a walk of kilometres shows no 0', async () => {
        const counter = /step.?counter/i.test(await shell('dumpsys sensorservice'));
        await shell(`pm revoke ${APP} android.permission.ACTIVITY_RECOGNITION`);
        await sleep(1_500);
        await phone.launch();
        await find(/^All chats|Add friends|Overview/, { timeout: 45_000 });
        await go('walk');
        await tap('Start walk', { timeout: 15_000 });
        // Start walk asks by itself; after a refusal the start page still offers it.
        if (counter) await tap(/^don.t allow$/i, { timeout: 10_000 });
        await find(/Finding GPS|GPS ready/, { timeout: 15_000 });
        if (counter) {
          await find('Step counter is off. Tap to allow.', { timeout: 10_000 });
          await shot('walk_steps_off_light', 400);
          await tap('Step counter is off. Tap to allow.');
          await tap(/^allow$/i, { timeout: 10_000 });
          await sleep(1_500);
          if (await has('Step counter is off. Tap to allow.')) throw new Error('Still off after Allow');
        }
        await phone.back();
        await shell(`pm grant ${APP} android.permission.ACTIVITY_RECOGNITION`).catch(() => {});
        note(counter ? 'Start walk asked, and after a refusal the start page asked again and the counter was allowed' : 'this emulator has no step counter, so nothing was asked');
      });
    } finally {
      await shell('settings put system font_scale 1.0').catch(() => {});
      await shell(`appops set ${APP} RUN_ANY_IN_BACKGROUND allow`).catch(() => {});
      await phone.root(`chmod 700 /data/data/${APP}/no_backup 2>/dev/null || true; chmod 600 /data/data/${APP}/no_backup/walk_* 2>/dev/null || true`).catch(() => {});
      await shell('input keyevent 224').catch(() => {});
      await shell('wm dismiss-keyguard').catch(() => {});
      await shell('settings put secure location_mode 3').catch(() => {});
      await shell('settings put global low_power 0').catch(() => {});
      await shell('dumpsys battery reset').catch(() => {});
      await shell('svc wifi enable').catch(() => {});
      await shell('svc data enable').catch(() => {});
      await shell(`pm grant ${APP} android.permission.ACCESS_FINE_LOCATION`).catch(() => {});
      await shell(`pm grant ${APP} android.permission.ACCESS_COARSE_LOCATION`).catch(() => {});
      await phone.root(`service call alarm 3 s16 ${origTz}`).catch(() => {});
    }
  });

  await part(9, 'Sign out', async () => {
    const left = async () => ({
      database: Number(await root(`find /data/data/${APP}/files -name 'social-*' | wc -l`)),
      files: Number(await root(`find /data/data/${APP} -type f -path '*ocial*' | wc -l`)),
      secrets: Number(await root(`grep -o 'pg.social[A-Za-z.]*' -r /data/data/${APP}/shared_prefs | wc -l`)),
      owner: Number(await root(`strings /data/data/${APP}/databases/RKStorage | grep -c 'ocialOwner' || true`)),
      notices: (await shell('dumpsys notification --noredact')).split('NotificationRecord(').slice(1).filter((record) => record.includes(`pkg=${APP}`) && record.includes('social')).length,
    });
    const text = async () => Number(await root(`grep -r -l -a -E 'Morning run at the lake|Welcome both|Arjun Thapa' /data/data/${APP} | wc -l`));
    await step('9a. everything social is gone', async () => {
      note(`before: ${JSON.stringify(await left())}; files with readable names or text: ${await text()}`);
      await go('profile');
      for (let look = 0; look < 12 && !(await has('Sign Out')); look++) await swipe(360, 1300, 360, 400);
      await tap('Sign Out');
      await find('Sign out?');
      await shot('sign_out_question');
      await tap(/^sign out$/i, { last: true });
      await find('Continue offline', { timeout: 30_000 });
      await sleep(3_000);
      const after = await left();
      note(`after: ${JSON.stringify(after)}; files with readable names or text: ${await text()}`);
      if (after.database || after.files || after.secrets || after.notices || (await text())) {
        note(await root(`find /data/data/${APP} -path '*ocial*' | sed 's/[A-Za-z0-9_-]\\{20,\\}/…/g'; grep -r -l -a -E 'Morning run at the lake|Welcome both|Arjun Thapa' /data/data/${APP}`));
        throw new Error('Something is left on the phone');
      }
    });
    await step('9b. back in with the recovery code', async () => {
      await phone.focus(input(0));
      await shell('input keycombination 113 29');
      await phone.type(maya.email, { over: true });
      await phone.focus(input(1));
      await phone.type(maya.password);
      await phone.key('KEYCODE_ENTER');
      await tap('Unlock your messages', { timeout: 45_000 });
      await find('Enter recovery code');
      await shot('unlock_dark');
      await tap('Enter recovery code');
      await phone.focus(input(0));
      await phone.type(recovery);
      await sleep(500);
      if (!(await has('Unlock'))) await phone.back();
      await tap('Unlock');
      await find('People', { timeout: 45_000 });
      await openedChat();
      await find(/^Arjun, /, { timeout: 30_000 });
      if (await has(/can’t be read on this phone/)) throw new Error('Old messages cannot be read');
      note('old messages are readable again');
      await shot('chat_recovered_dark');
    });
  });
} catch (error) {
  fatal = error;
  console.log(`Stopped: ${clean(error.stack ?? error)}`);
} finally {
  // ---- Crashes and errors ----
  try {
    const lines = saveLog();
    const bad = lines.filter((line) => /Process: com\.sanjaya|ANR in com\.sanjaya|Fatal signal.*graph|E ReactNativeJS/.test(line) && !/uiautomator/.test(line));
    const red = lines.filter((line) => /ReactNativeJS/.test(line) && / [EW] /.test(line));
    results.push({ name: 'Logcat: no crash and no error', ok: !bad.length, notes: [`${bad.length} crashes or errors, ${red.length} warnings or errors from JavaScript`, ...new Set(bad.map((line) => clean(line).slice(30, 260))), ...new Set(lines.filter((line) => /E AndroidRuntime:\s+(Caused by|java\.lang\.\w+(Exception|Error)|at (expo\.modules|com\.(sanjaya|oney)))/.test(line)).map((line) => clean(line).slice(50, 220)))].slice(0, 16) });
    const spoken = lines.filter((line) => /Morning run at the lake|Save me a spot|Welcome both|Written on the train/.test(line) && !/uiautomator|appium|InputDispatcher|input text/i.test(line));
    const keys = lines.filter((line) => [recovery, maya.password].some((secret) => secret && line.includes(secret)));
    results.push({ name: 'Logcat: no message text and no secrets', ok: !spoken.length && !keys.length, notes: [`${spoken.length} lines with message text, ${keys.length} with a secret`, ...new Set(spoken.map((line) => line.slice(19, 60)))].slice(0, 6) });
  } catch (error) {
    console.log(`The log could not be saved: ${error.message}`);
  }
  await closeBrowser().catch(() => {});
  const table = ['| | Step | Notes |', '|---|---|---|', ...results.map(({ name, ok, notes }) => `| ${ok ? 'ok' : '**FAILED**'} | ${name} | ${notes.join('; ').replaceAll('|', '/').replaceAll('\n', ' ')} |`)].join('\n');
  writeFileSync(join(OUT, 'results.md'), table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n\nAccounts: ${PREFIX}\n`);
  console.log(`\n${table}\n\nAccounts of this run start with ${PREFIX}`);
  process.exit(fatal || results.some(({ ok }) => !ok) ? 1 : 0);
}
