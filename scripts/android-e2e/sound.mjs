// The emulator's microphone and speaker, over its own gRPC interface: a runner has no sound card.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import grpc from '@grpc/grpc-js';
import loader from '@grpc/proto-loader';

const RATE = 44_100;
const FORMAT = { samplingRate: RATE, channels: 'Mono', format: 'AUD_FMT_S16', mode: 'MODE_REAL_TIME' };
const STEP_MS = 20;

/** Eight seconds that sound like someone talking: a wavering low voice in syllables, with pauses. */
function voice() {
  const length = RATE * 8;
  const wave = Buffer.alloc(length * 2);
  let phase = 0;
  for (let index = 0; index < length; index++) {
    const at = index / RATE;
    phase += (2 * Math.PI * (150 + 50 * Math.sin(at * 5) + 20 * Math.sin(at * 17))) / RATE;
    const loud = Math.max(0, Math.sin(at * 2 * Math.PI * 2.5)) * (at % 4 < 3.2 ? 1 : 0);
    let value = 0;
    for (let tone = 1; tone <= 12; tone++) value += (Math.sin(phase * tone) / tone) * (1 + Math.sin(at * 3 + tone));
    wave.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value * loud * 0.3)) * 28_000), index * 2);
  }
  return wave;
}

/** The same voice for the runner's sound server, whose default source the emulator records. */
let player;
export function speak() {
  const file = join(tmpdir(), 'voice.raw');
  writeFileSync(file, voice());
  player = spawn('sh', ['-c', `while paplay --raw --device=voice --rate=${RATE} --channels=1 --format=s16le ${file}; do :; done`], { stdio: 'ignore', detached: true });
}
export const hush = () => { if (player) try { process.kill(-player.pid); } catch { /* already gone */ } };

/** Some emulators want the token they wrote beside their running device. */
function pass() {
  const metadata = new grpc.Metadata();
  const folders = [process.env.XDG_RUNTIME_DIR, join(homedir(), '.android')].filter(Boolean).map((home) => join(home, 'avd', 'running'));
  for (const folder of folders.filter(existsSync)) {
    for (const file of readdirSync(folder)) {
      const token = /^grpc\.token=(.+)$/m.exec(readFileSync(join(folder, file), 'utf8'))?.[1];
      if (token) metadata.set('authorization', `Bearer ${token.trim()}`);
    }
  }
  return metadata;
}

let heard = [];
let problems = 0;
export const soundProblems = () => problems;
const problem = (what) => (error) => { if (problems++ < 6) console.log(`${what}: ${error.code} ${String(error.details ?? error.message).slice(0, 160)}`); };

export function startSound(port) {
  const file = join(process.env.ANDROID_HOME, 'emulator', 'lib', 'emulator_controller.proto');
  const { EmulatorController } = grpc.loadPackageDefinition(loader.loadSync(file, { enums: String, longs: Number, defaults: true })).android.emulation.control;
  const emulator = new EmulatorController(`127.0.0.1:${port}`, grpc.credentials.createInsecure());

  const listen = () => {
    const stream = emulator.streamAudio(FORMAT, pass());
    stream.on('data', ({ audio }) => heard.push(audio));
    stream.on('error', (error) => { problem('speaker')(error); setTimeout(listen, 2_000); });
  };
  listen();

  const wave = voice();
  let stream;
  let again = true;
  const talk = (format = FORMAT) => {
    stream = emulator.injectAudio(pass(), (error) => {
      clearInterval(timer);
      if (error) problem('microphone')(error);
      if (again) setTimeout(talk, 1_000);
    });
    stream.on('error', () => {});
    const started = Date.now();
    let sent = 0;
    const timer = setInterval(() => {
      while (sent * STEP_MS <= Date.now() - started) {
        const size = (RATE * STEP_MS * 2) / 1000;
        const from = (sent * size) % (wave.length - (wave.length % size));
        stream.write({ format, timestamp: Date.now() * 1000, audio: wave.subarray(from, from + size) });
        sent++;
      }
    }, STEP_MS);
  };
  talk();
  /** Ends the stream and starts another one, for trying ways. */
  return async (format) => {
    again = false;
    stream.end();
    await new Promise((resolve) => setTimeout(resolve, 300));
    talk({ ...FORMAT, ...format });
  };
}

export function loudnessOf(sound) {
  let sum = 0;
  const count = Math.floor(sound.length / 2);
  for (let index = 0; index < count; index++) sum += sound.readInt16LE(index * 2) ** 2;
  return count ? Math.round(Math.sqrt(sum / count)) : 0;
}
/** How loud the phone's speaker is over the next seconds, 0 to 32767. */
export async function loudness(seconds = 4) {
  heard = [];
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  return loudnessOf(Buffer.concat(heard));
}
// What plays while nobody listens is not kept.
setInterval(() => { if (heard.length > 5_000) heard = heard.slice(-500); }, 5_000).unref();
