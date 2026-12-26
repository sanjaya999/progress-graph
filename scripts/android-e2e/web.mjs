// The other people: Chromium on the staging website, with a made-up camera and microphone.
// The selectors follow progress-graph-web/scripts/ui-screenshots.mjs.
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';

import { OUT, sleep } from './phone.mjs';

export const BASE = process.env.BASE_URL ?? 'https://progress-graph-staging.vercel.app';
export const RUN = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}${process.env.GITHUB_RUN_ATTEMPT ?? ''}` : randomBytes(4).toString('hex');
const tag = randomBytes(3).toString('hex');
export const PREFIX = `e2e-${RUN}-`;

const person = (letter, name) => ({ letter, name, first: name.split(' ')[0], username: `e2e_${name.split(' ')[0].toLowerCase()}_${tag}`, email: `${PREFIX}${letter}@example.com`, password: randomBytes(18).toString('base64url'), id: null });
export const maya = person('a', 'Maya Rai');
export const arjun = person('b', 'Arjun Thapa');
export const nima = person('c', 'Nima Gurung');
/** Never on anyone else's screen, nor in what the server sends them. */
export const GOALS = ['Zebra practice', 'Quartz reading'];

/** Everything printed or saved goes through this: this repository is public. */
const secrets = [];
export function hide(value) {
  if (!value) return;
  secrets.push(value);
  console.log(`::add-mask::${value}`);
}
export const clean = (text) => secrets.reduce((all, value) => all.replaceAll(value, '…'), String(text))
  .replace(/\?[^\s'"]+/g, '')
  .replace(/[\w.+-]+@[\w.-]+/g, '<address>')
  .replace(/[A-Za-z0-9_-]{32,}(\.[A-Za-z0-9_-]+)*/g, '<…>');

/** One each: a window behind another one counts as hidden, and a hidden page marks nothing seen. */
const browsers = new Map();
const newBrowser = () => chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
export const closeBrowser = () => Promise.all([...browsers.values()].map((browser) => browser.close()));

export async function call({ context }, method, path, data) {
  const response = await context.request.fetch(`${BASE}${path}`, { method, data, failOnStatusCode: false });
  return { status: response.status(), body: await response.json().catch(() => ({})) };
}

const dateKey = (offset) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);

/** Makes the account, with two goals and a few days of them, and opens a page for it. */
export async function register(who) {
  hide(who.password);
  browsers.set(who.letter, await newBrowser());
  who.context = await browsers.get(who.letter).newContext({ viewport: { width: 412, height: 915 }, permissions: ['microphone', 'camera'] });
  const made = await call(who, 'POST', '/api/auth/register', { email: who.email, password: who.password, name: who.name });
  if (made.status !== 201) throw new Error(`register ${who.letter}: ${made.status}`);
  who.id = made.body.user.id;
  await call(who, 'PUT', '/api/preferences', { timeZone: 'Asia/Kathmandu' });
  for (const [index, title] of GOALS.entries()) {
    const { body } = await call(who, 'POST', '/api/goals', { cadence: 'daily', category: 'General', title, weight: 5 + index, collectionId: null });
    for (let day = 6; day >= 1; day--) {
      await call(who, 'POST', '/api/checkins', { goalId: body.goal?.id, periodKey: dateKey(day), status: (day * 7 + index + who.letter.charCodeAt(0)) % 3 ? 'done' : 'not_done' });
    }
  }
}

export async function openPage(who) {
  // Every connection is kept, so its numbers can be read.
  await who.context.addInitScript(() => {
    const Real = window.RTCPeerConnection;
    window.__connections = [];
    window.RTCPeerConnection = class extends Real {
      constructor(...args) {
        super(...args);
        window.__connections.push(this);
      }
    };
  });
  await who.context.addInitScript(() => {
    window.__seen = [];
    const mark = (what) => window.__seen.push(`${Math.round(performance.now())} ${what} ${document.visibilityState}`);
    mark('start');
    document.addEventListener('visibilitychange', () => mark('change'));
  });
  const page = await who.context.newPage();
  // Positions only: which chat they belong to stays out of the log.
  who.receipts = [];
  page.on('requestfinished', async (request) => {
    if (request.method() !== 'POST' || !/receipts$/.test(new URL(request.url()).pathname)) return;
    const response = await request.response().catch(() => null);
    who.receipts.push(`${response?.status()} ${(request.postData() ?? '').replace(/"conversationId":"[^"]*",?/g, '')}`);
  });
  who.page = page;
  who.files = new Map();
  page.setDefaultTimeout(25_000);
  const say = (what) => console.log(`web ${who.letter}: ${clean(what).slice(0, 300)}`);
  page.on('pageerror', (error) => say(`page error ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 400) say(`${response.status()} ${response.request().method()} ${response.url()}`);
    const file = /\/m\/m\/[^/]+\/([^/?]+)\?/.exec(response.url());
    if (file) who.files.set(file[1], response.request().method());
  });
}

export const open = ({ page }, path) => page.goto(`${BASE}${path}`, { waitUntil: 'load' });

export async function setUp(who) {
  const { page } = who;
  await open(who, '/people/setup');
  await page.getByLabel('Name', { exact: true }).fill(who.name);
  await page.getByLabel('Username').fill(who.username);
  await page.getByText('Free', { exact: true }).waitFor();
  await page.getByText('Continue', { exact: true }).click();
  await page.getByTestId('recovery-code').waitFor();
  await page.getByText('I saved it').click();
  await page.waitForURL('**/people');
}

export const field = ({ page }) => page.getByRole('textbox', { name: 'Message', exact: true });
export const saying = ({ page }, text) => page.getByRole('log').getByText(text, { exact: true }).first();
export const article = ({ page }, text) => page.getByRole('article').filter({ hasText: text }).last();
export async function say(from, text) {
  await field(from).fill(text);
  await field(from).press('Enter');
}
export async function menu(who, text, item) {
  await saying(who, text).click({ button: 'right' });
  await who.page.getByRole('menuitem', { name: item, exact: true }).click();
}
export async function openChatWith(who, title) {
  await open(who, '/chats');
  await who.page.getByRole('link', { name: new RegExp(title) }).first().click();
  await who.page.waitForURL('**/chats/*');
  await field(who).waitFor();
  return new URL(who.page.url()).pathname.split('/').pop();
}
export const shotWeb = ({ page, letter }, name) => page?.screenshot({ path: `${OUT}/web-${letter}_${name}.png` }).catch(() => {});

/** What the server holds for a file, exactly as it is stored. */
export async function stored(who, id) {
  const { status, body } = await call(who, 'GET', `/api/social/media/${id}`);
  if (status !== 200) throw new Error(`media: ${status}`);
  const bytes = await (await who.context.request.get(body.url)).body();
  const counts = new Array(256).fill(0);
  for (const byte of bytes) counts[byte]++;
  const entropy = -counts.reduce((sum, count) => (count ? sum + (count / bytes.length) * Math.log2(count / bytes.length) : sum), 0);
  const head = bytes.subarray(0, 16).toString('latin1');
  const isKnown = /^(RIFF|\xff\xd8\xff|\x89PNG|GIF8|OggS|\x1aE\xdf\xa3|ID3)|^.{4}ftyp/s.test(head) || ['VP8', 'Exif', 'JFIF', 'ftyp', 'moov', 'Opus'].some((mark) => bytes.includes(mark) && bytes.length < 40_000);
  return { size: bytes.length, entropy: Number(entropy.toFixed(3)), sealed: !isKnown && entropy > (bytes.length > 20_000 ? 7.95 : 7.5) };
}

/** What this browser gets and sends over its calls right now. */
export const media = ({ page }) => page.evaluate(async () => {
  const sum = { state: [], audioIn: 0, audioBytesIn: 0, energyIn: 0, videoIn: 0, framesDecoded: 0, frameSize: '', audioOut: 0, framesOut: 0, heardBack: 0, route: '' };
  for (const connection of window.__connections) {
    if (connection.connectionState === 'closed') continue;
    sum.state.push(connection.connectionState);
    const stats = await connection.getStats();
    stats.forEach((entry) => {
      if (entry.type === 'inbound-rtp' && entry.kind === 'audio') { sum.audioIn += entry.packetsReceived; sum.audioBytesIn += entry.bytesReceived; sum.energyIn += entry.totalAudioEnergy ?? 0; }
      if (entry.type === 'inbound-rtp' && entry.kind === 'video') { sum.videoIn += entry.packetsReceived; sum.framesDecoded += entry.framesDecoded; sum.frameSize = `${entry.frameWidth ?? 0}x${entry.frameHeight ?? 0}`; }
      if (entry.type === 'outbound-rtp' && entry.kind === 'audio') sum.audioOut += entry.packetsSent;
      if (entry.type === 'outbound-rtp' && entry.kind === 'video') sum.framesOut += entry.framesEncoded;
      // Written by the phone about what it received.
      if (entry.type === 'remote-inbound-rtp') sum.heardBack += 1;
      if (entry.type === 'candidate-pair' && entry.nominated && entry.state === 'succeeded') sum.route = `${stats.get(entry.localCandidateId)?.candidateType} to ${stats.get(entry.remoteCandidateId)?.candidateType}`;
    });
  }
  return sum;
});

export async function until(check, what, timeout = 25_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Did not happen: ${what}`);
    await sleep(500);
  }
}

/** Drawn in the page: hills under a sun with fine grain, so it compresses like a photo. */
export async function picture({ page }, hue, width, height, type = 'image/jpeg') {
  return Buffer.from(await page.evaluate(([hue, width, height, type]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ink = canvas.getContext('2d');
    const air = ink.createLinearGradient(0, 0, 0, height);
    air.addColorStop(0, `hsl(${hue} 70% 62%)`);
    air.addColorStop(1, `hsl(${hue + 30} 85% 84%)`);
    ink.fillStyle = air;
    ink.fillRect(0, 0, width, height);
    for (let layer = 0; layer < 3; layer++) {
      ink.fillStyle = `hsl(${hue + 120} ${38 - layer * 6}% ${52 - layer * 14}%)`;
      ink.beginPath();
      ink.moveTo(0, height);
      for (let x = 0; x <= width; x += 8) ink.lineTo(x, height * (0.56 + layer * 0.13) - Math.sin((x / width) * (5 + layer * 2) + layer * 2) * height * 0.07);
      ink.lineTo(width, height);
      ink.fill();
    }
    for (let dot = 0; dot < 60_000; dot++) {
      ink.fillStyle = `hsla(${hue + Math.random() * 90} 60% ${30 + Math.random() * 50}% / 0.35)`;
      ink.fillRect(Math.random() * width, Math.random() * height, 6, 6);
    }
    return canvas.toDataURL(type, 0.95).split(',')[1];
  }, [hue, width, height, type]), 'base64');
}
