// Writes the chime the workout-live module plays when a rest ends: two soft
// bell notes, G5 then C6, as a mono 16-bit WAV. No dependencies.
//   node apps/mobile/scripts/generate-rest-chime.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22_050;
const LENGTH_S = 0.6;
const PEAK = 0.7; // about -3 dBFS
const NOTES = [
  { hz: 783.99, at: 0, decay: 9 },
  { hz: 1046.5, at: 0.16, decay: 7 },
];
const ATTACK_S = 0.006;

const samples = new Float64Array(Math.round(RATE * LENGTH_S));
for (const note of NOTES) {
  const start = Math.round(note.at * RATE);
  for (let i = start; i < samples.length; i++) {
    const t = (i - start) / RATE;
    const envelope = Math.min(1, t / ATTACK_S) * Math.exp(-note.decay * t);
    // A quiet octave above gives the bell its shimmer.
    const tone = Math.sin(2 * Math.PI * note.hz * t) + 0.25 * Math.sin(4 * Math.PI * note.hz * t);
    samples[i] += envelope * tone;
  }
}
// Fade the tail to silence so the clip never ends on a click.
const fade = Math.round(RATE * 0.05);
for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;

const max = samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
const data = Buffer.alloc(samples.length * 2);
samples.forEach((value, i) => data.writeInt16LE(Math.round((value / max) * PEAK * 32_767), i * 2));

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);

const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '../modules/workout-live/android/src/main/res/raw/rest_chime.wav',
);
writeFileSync(out, Buffer.concat([header, data]));
console.log(`${out} (${header.length + data.length} bytes)`);
