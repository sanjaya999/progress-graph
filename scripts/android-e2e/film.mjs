// Records the emulator's screen and measures the recording frame by frame, in dp.
import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { adb, OUT, shell, sleep } from './phone.mjs';

const exec = promisify(execFile);

/** Records what happens during `task`. Returns the path of the recording. */
export async function record(name, task) {
  const remote = `/sdcard/${name}.mp4`;
  const file = join(OUT, `${name}.mp4`);
  const recorder = spawn('adb', ['shell', 'screenrecord', '--bit-rate', '16000000', '--time-limit', '120', remote], { stdio: 'inherit' });
  const ended = new Promise((resolve) => recorder.on('close', resolve));
  await sleep(1500);
  try {
    await task();
    await sleep(700);
  } finally {
    await shell('pkill -INT screenrecord || true');
    await ended;
    // The file is closed a moment after the recorder is told to stop.
    await sleep(1000);
  }
  await adb('pull', remote, file);
  return file;
}

/** Every frame of a recording: `{ index, time, width, height, at(x, y) → [r, g, b] }`, in pixels. */
export async function* frames(file) {
  const probe = async (...args) => (await exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...args, '-of', 'csv=p=0', file], { maxBuffer: 64 << 20 })).stdout.trim();
  const [width, height] = (await probe('-show_entries', 'stream=width,height')).split(',').map(Number);
  const times = (await probe('-show_entries', 'frame=pts_time')).split('\n').map(parseFloat);
  const size = width * height * 3;
  const decoder = spawn('ffmpeg', ['-v', 'fatal', '-i', file, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  let index = 0;
  let filled = 0;
  let pixels = Buffer.allocUnsafe(size);
  for await (const chunk of decoder.stdout) {
    for (let from = 0; from < chunk.length;) {
      const taken = chunk.copy(pixels, filled, from, from + size - filled);
      from += taken;
      filled += taken;
      if (filled < size) break;
      const data = pixels;
      yield { index, time: times[index] ?? 0, width, height, at: (x, y) => data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3) };
      index++;
      filled = 0;
      pixels = Buffer.allocUnsafe(size);
    }
  }
}

/** Writes single frames of a recording as pictures, named after what they show. */
export async function stills(file, name, indexes) {
  const wanted = [...new Set(indexes)].slice(0, 12);
  for (const index of wanted) {
    await exec('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', `select=eq(n\\,${index})`, '-fps_mode', 'passthrough', '-frames:v', '1', join(OUT, `${name}_frame${String(index).padStart(4, '0')}.png`)]);
  }
}

/** The screen as it is now, with the same `at` as a frame. */
export async function screen() {
  const { stdout } = await exec('adb', ['exec-out', 'screencap'], { encoding: 'buffer', maxBuffer: 256 << 20 });
  const width = stdout.readUInt32LE(0);
  const height = stdout.readUInt32LE(4);
  const head = stdout.length - width * height * 4;
  return { width, height, at: (x, y) => stdout.subarray(head + (y * width + x) * 4, head + (y * width + x) * 4 + 3) };
}

const near = (a, b, slack) => Math.abs(a[0] - b[0]) <= slack && Math.abs(a[1] - b[1]) <= slack && Math.abs(a[2] - b[2]) <= slack;
/** Video compression moves a flat color by a few steps. */
const SLACK = 14;

/** Runs of pixels that pass `test` along a line, as [first, last]. */
function runs(length, test, from = 0) {
  const found = [];
  let start = -1;
  for (let place = from; place <= length; place++) {
    const ok = place < length && test(place);
    if (ok && start < 0) start = place;
    else if (!ok && start >= 0) {
      found.push([start, place - 1]);
      start = -1;
    }
  }
  return found;
}

/**
 * Where the ribbon, its number, the curve's end, the first goal's answers and the page's last card
 * stand in a frame, in dp. Null for what is not found. `look` holds the colors and places read from
 * the page at rest; `look.above`, once known, says how far the number and the dot belong above the
 * foot: of the things that look like them, such as icons in the status bar, the nearest counts.
 */
export function measureToday(frame, look) {
  const { scale, width } = look;
  const px = (dp) => Math.round(dp * scale);
  const dp = (pixels) => pixels / scale;
  const bottom = px(look.barTop - 4);
  const column = (x) => (y) => frame.at(px(x), y);

  // The ribbon's color reaches its foot undisturbed between the ranges and Ghost.
  const clear = column(look.clearX);
  const ribbon = runs(bottom, (y) => near(clear(y), look.stage, SLACK)).filter(([from, to]) => to - from > px(18)).at(-1);
  const foot = ribbon ? dp(ribbon[1] + 1) : null;

  // The middle answer, Semi: a flat block of its own color, between its word and its points.
  const semi = column(look.semiX);
  const block = runs(bottom, (y) => near(semi(y), look.semi, SLACK)).find(([from, to]) => Math.abs(dp(to - from + 1) - look.semiHeight) < 3);
  const answers = block ? dp(block[0]) : null;

  // The number: rows with ink left of its words. Its run of rows is as tall as the digits.
  const ink = (x, y) => near(frame.at(x, y), look.ink, 40);
  const rows = (fromX, toX, until) => runs(until, (y) => {
    for (let x = px(fromX); x < px(toX); x += 2) if (ink(x, y)) return true;
    return false;
  });
  const limit = foot === null ? bottom : px(foot);
  const nearest = (found, place, part) => look.above && foot !== null
    ? found.sort((a, b) => Math.abs(foot - place(a) - look.above[part]) - Math.abs(foot - place(b) - look.above[part]))[0]
    : found[0];
  const numberAt = ([, to]) => dp(to);
  const number = nearest(rows(20, look.numberRight, limit).filter(([from, to]) => from > 0 && Math.abs(dp(to - from + 1) - look.numberHeight) < 4), numberAt, 'number');

  // The dot at the curve's end, the only thing that tall and solid in its column.
  const end = column(width - 72);
  const dotAt = ([from, to]) => dp((from + to) / 2);
  const dot = nearest(runs(limit, (y) => near(end(y), look.ink, 40)).filter(([from, to]) => from > 0 && dp(to - from + 1) > 11 && dp(to - from + 1) < 24), dotAt, 'dot');

  // Where the last card ends and the bare page begins, when that is above the bar.
  const last = column(look.lastX);
  let bare = bottom;
  while (look.canvas && bare > 0 && near(last(bare - 1), look.canvas, 5)) bare--;

  return { foot, answers, number: number ? numberAt(number) : null, dot: dot ? dotAt(dot) : null, pageEnd: bare < bottom ? dp(bare) : null };
}

/** How far the page scrolls before the folded ribbon stays. */
const TRAVEL = 388;
/** How far the parts of the ribbon may drift from each other in a frame: a pixel of scrolling and a pixel of video. */
const DRIFT = 1.5;
/** Android stretches the whole page when it is pulled past an end: at most this part of a distance, and this far. */
const STRETCH = { part: 0.045, far: 32 };
/** The number and the dot are looked for where the status bar's own icons are not. */
const SIGHT = { number: 85, dot: 55 };

/** Frames in which the parts of the page do not move as one piece, and how many were compared. */
export function slips(rows, { look, rest }) {
  const folded = rest.foot - TRAVEL;
  const faults = [];
  const fault = (found, what) => faults.push({ index: found.index, what });
  const compared = { answers: 0, number: 0, dot: 0, folded: 0, stretched: 0 };
  for (const now of rows) {
    if (now.foot === null) { fault(now, 'no foot'); continue; }
    const travelling = now.foot > folded + 1;
    // Past the top the foot stands lower than at rest; past the end the last card is in sight, pulled up.
    const pulledDown = now.foot > rest.foot + 1;
    const pulledUp = now.foot < folded - 1;
    if (pulledDown || pulledUp) compared.stretched++;
    if (pulledDown && now.foot - rest.foot > STRETCH.far) fault(now, `foot at ${now.foot}, below its place ${rest.foot}`);
    if (pulledUp && !(now.pageEnd !== null && now.pageEnd < rest.pageEnd + DRIFT && now.pageEnd > rest.pageEnd - STRETCH.far && folded - now.foot < STRETCH.far)) {
      fault(now, `foot at ${now.foot}, above its place ${folded}, with the page's end at ${now.pageEnd}`);
    }
    const allowed = (distance) => DRIFT + (pulledDown ? distance * STRETCH.part : 0);
    if (!travelling) {
      compared.folded++;
      if (now.answers !== null && now.answers - now.foot > rest.answers - rest.foot + DRIFT) fault(now, 'a gap under the folded foot');
      continue;
    }
    if (now.answers === null) fault(now, `the first goal is under a foot at ${now.foot}`);
    else {
      compared.answers++;
      const drift = now.answers - now.foot - (rest.answers - rest.foot);
      if (Math.abs(drift) > allowed(rest.answers - rest.foot)) fault(now, `first goal ${drift.toFixed(1)} dp off the foot`);
    }
    for (const part of ['number', 'dot']) {
      const belongs = now.foot - look.above[part];
      if (belongs < SIGHT[part]) continue;
      if (now[part] === null) { fault(now, `no ${part} where it belongs, at ${belongs.toFixed(1)}`); continue; }
      compared[part]++;
      const drift = belongs - now[part];
      if (Math.abs(drift) > allowed(look.above[part])) fault(now, `${part} ${drift.toFixed(1)} dp off the foot`);
    }
  }
  return { faults, compared };
}

/** The pill's edges in the bar, in dp, along a line above its icons. Null when the bar is not there. */
export function measurePill(frame, look) {
  const y = Math.round(look.pillRow * look.scale);
  const found = runs(frame.width, (x) => near(frame.at(x, y), look.primary, SLACK + 6)).filter(([from, to]) => to - from > 20 * look.scale);
  return found.length === 1 ? { left: found[0][0] / look.scale, right: (found[0][1] + 1) / look.scale } : null;
}
