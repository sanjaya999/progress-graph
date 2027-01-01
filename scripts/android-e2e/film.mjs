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
  const decoder = spawn('ffmpeg', ['-v', 'error', '-i', file, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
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
 * Where the ribbon, its number, the curve's end and the first goal's answers stand in a frame, in dp.
 * Null for what is not wholly in sight. `look` holds the colors and places read from the page at rest.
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
  const number = rows(20, look.numberRight, limit).find(([from, to]) => from > 0 && Math.abs(dp(to - from + 1) - look.numberHeight) < 4);

  // The dot at the curve's end, the only thing that tall and solid in its column.
  const end = column(width - 72);
  const dot = runs(limit, (y) => near(end(y), look.ink, 40)).find(([from, to]) => from > 0 && dp(to - from + 1) > 11 && dp(to - from + 1) < 24);

  return { foot, answers, number: number ? dp(number[1]) : null, dot: dot ? dp((dot[0] + dot[1]) / 2) : null };
}

/** The pill's edges in the bar, in dp, along a line above its icons. Null when the bar is not there. */
export function measurePill(frame, look) {
  const y = Math.round(look.pillRow * look.scale);
  const found = runs(frame.width, (x) => near(frame.at(x, y), look.primary, SLACK + 6)).filter(([from, to]) => to - from > 20 * look.scale);
  return found.length === 1 ? { left: found[0][0] / look.scale, right: (found[0][1] + 1) / look.scale } : null;
}
