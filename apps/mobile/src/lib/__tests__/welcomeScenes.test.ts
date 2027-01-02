import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { HexColor, Palette, ThemeMode } from '../palette.ts';

const { BODIES } = await import('../body.ts');
const { PALETTES, paletteFromSeed } = await import('../palette.ts');
const { bigTarget } = await import('../momentum.ts');
const { estimateWalkCalories } = await import('../walk/calories.ts');
const { nextTarget } = await import('../todayGraph.ts');
const { welcomeLook } = await import('../welcome/look.ts');
const { LIFTS, MEALS, WALK_FACTS, WATER, WEEKS, dayAt, dayWords, drunk, headlineOf, isToCome, levelOf, litBy, tappedSet, truthOf } = await import('../welcome/scenes.ts');

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

const THEMES: Array<[string, ThemeMode, Palette]> = (['light', 'dark'] as const).flatMap((mode) => [
  [`plain ${mode}`, mode, PALETTES[mode]] as [string, ThemeMode, Palette],
  ...(['#4A7BC8', '#B0506A', '#8A7A2A', '#5E8C61', '#7C7C7C', '#F2C400', '#7A3FF2'] as HexColor[]).map((seed): [string, ThemeMode, Palette] => [`${seed} ${mode}`, mode, paletteFromSeed(mode, seed)]),
]);

test('every word can be read in every theme', () => {
  for (const [name, mode, colors] of THEMES) {
    const look = welcomeLook(mode, colors);
    const pairs: Array<[string, string, string]> = [
      ['ink on the stage', look.ink, look.stage], ['tone on the stage', look.tone, look.stage], ['quiet on the stage', look.quiet, look.stage],
      ['ink on the card', look.ink, look.slot], ['quiet on the card', look.quiet, look.slot],
      ['ink on a tile', look.ink, look.tile], ['quiet on a tile', look.quiet, look.tile], ['tone on a tile', look.tone, look.tile],
      ['ink on what is open', look.ink, look.open], ['on tone', look.onTone, look.tone], ['tone on the ground', look.tone, look.ground],
      ['food', look.food.tone, look.food.stage], ['ink on food', look.ink, look.food.stage], ['on food', look.food.onTone, look.food.tone],
      ['ink on a goal', look.ink, look.card], ['ink on a picked goal', look.ink, look.picked], ['ink on a badge', look.ink, look.badge], ['a hint', look.hint, look.card],
    ];
    for (const [what, a, b] of pairs) assert.ok(contrast(a, b) >= 4.5, `${what}, ${name}: ${contrast(a, b).toFixed(2)}`);
  }
});

test('the squares are greener the better the day', () => {
  for (const [, mode, colors] of THEMES) {
    const { levels } = welcomeLook(mode, colors);
    assert.equal(levels.length, 5);
    assert.equal(levels[4], colors.done);
    assert.equal(new Set(levels).size, 5);
  }
});

test('every muscle in front has an exercise that lights it', () => {
  for (const { muscle } of BODIES.man.front.parts) {
    const lit = litBy({ [muscle]: 1 });
    assert.ok(LIFTS[muscle] && (lit.get(muscle) ?? 0) > 0.4, muscle);
  }
});

test('a set lights its muscles, helpers half as much', () => {
  const lit = litBy({ chest: 2 });
  assert.equal(lit.get('chest')!.toFixed(2), '0.76');
  assert.equal(lit.get('triceps')!.toFixed(2), '0.49');
  assert.equal(lit.has('abs'), false);
  assert.equal(litBy({ chest: 0 }).size, 0);
  assert.equal(litBy({ chest: 3, triceps: 3 }).get('triceps'), 1);
});

test('a tap on a set does it, and on the last one takes it back', () => {
  assert.deepEqual([tappedSet(1, 1), tappedSet(1, 3), tappedSet(3, 2), tappedSet(0, 1)], [0, 3, 2, 1]);
});

test('water goes up by a glass and starts again when the goal is reached', () => {
  let amount: number = WATER.from;
  for (let glass = 0; glass < 6; glass++) amount = drunk(amount);
  assert.equal(amount, WATER.goal);
  assert.equal(drunk(amount), WATER.from);
});

test('the meals add up', () => {
  const left = (text: string) => Number(text.match(/\d+/)?.[0] ?? 0);
  MEALS.slice(0, -1).forEach((meal, at) => assert.equal(left(meal.left) - left(meal.next), left(MEALS[at + 1].left)));
  MEALS.forEach(({ left: text, level }) => assert.ok(Math.abs(level - (1900 - left(text)) / 1900) < 0.01, text));
});

test('the calories of the walk are the ones the app would estimate', () => {
  const [[km], [time], [kcal]] = WALK_FACTS;
  const [minutes, seconds] = time.split(':').map(Number);
  const movingMs = (minutes * 60 + seconds) * 1000;
  assert.equal(`~${estimateWalkCalories({ distanceM: Number(km) * 1000, movingMs, elevationGainM: 0, weightKg: 70 })}`, kcal);
});

test('a tap on a square finds its day', () => {
  assert.deepEqual(dayAt(0, 0, 32), { week: 0, day: 0 });
  assert.deepEqual(dayAt(319, 191, 32), { week: 9, day: 5 });
  assert.equal(dayAt(319, 223, 32), null);
  assert.equal(dayAt(320, 10, 32), null);
  assert.equal(dayAt(-1, 10, 32), null);
  assert.ok(isToCome(WEEKS - 1, 6));
  assert.deepEqual(dayWords({ week: 0, day: 0 }).title, 'Mon, Oct 26');
  assert.match(dayWords({ week: 9, day: 5 }).title, /^Sat, Jan 2$/);
});

test('Tuesday is the best day on the map too', () => {
  const average = (day: number) => Array.from({ length: WEEKS - 1 }, (_, week) => levelOf(week, day) as number).reduce((sum, level) => sum + level, 0);
  const all = [0, 1, 2, 3, 4, 5, 6].map(average);
  assert.equal(all.indexOf(Math.max(...all)), 1);
});

test('the targets are the ones the app would show', () => {
  assert.equal(nextTarget(157), 200);
  assert.equal(nextTarget(165) - 165, 35);
  assert.equal(bigTarget(165), 250);
});

test('each edition says only what is true there', () => {
  const words = (isAndroid: boolean, hasAccount: boolean) => JSON.stringify([true, false].map((hasInternet) => truthOf({ isAndroid, hasAccount, isAgain: false }, hasInternet)));
  assert.match(words(true, true), /Weekly steps/);
  assert.doesNotMatch(words(false, true), /steps|Screen time/);
  // Without an account nothing is on a server.
  assert.doesNotMatch(words(true, false), /Our server|Leaves this phone/);
  assert.equal(headlineOf('truth', { hasAccount: false, hasInternet: true })[1], 'on your phone.');
  assert.equal(headlineOf('truth', { hasAccount: true, hasInternet: false })[1], 'Keep going.');
});
