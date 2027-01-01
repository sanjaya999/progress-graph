import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MATERIAL_PALETTES, PALETTES, paletteFromSeed } from '../palette.ts';
import type { HexColor, ThemeMode } from '../palette.ts';
import { tintOf } from '../tint.ts';

const { FOOD, addCalories, against, faintOn, fitOf, numberSize, tankLooks, weekOf, yearOf } = await import('../nutritionView.ts');

test('a day against its goal, as in the approved picture', () => {
  assert.deepEqual(against(1157, 1900), { gap: 743, over: false, level: 1157 / 1900, percent: 61, full: false });
  assert.deepEqual(against(2094, 1900), { gap: 194, over: true, level: 1, percent: 110, full: false });
  assert.equal(against(1850, 1900).full, true);
  assert.equal(against(1900, 1900).full, true);
});

test('over begins at a whole number, so it never says 0 over', () => {
  assert.equal(against(1900.4, 1900).over, false);
  assert.equal(against(1900.4, 1900).gap, 0);
  assert.equal(against(1900.6, 1900).over, true);
  assert.equal(against(1900.6, 1900).gap, 1);
});

test('nothing eaten, and a macro with a goal of 0', () => {
  assert.deepEqual(against(0, 1900), { gap: 1900, over: false, level: 0, percent: 0, full: false });
  assert.deepEqual(against(0, 0), { gap: 0, over: false, level: 0, percent: 0, full: false });
  assert.deepEqual(against(12, 0), { gap: 12, over: true, level: 1, percent: 0, full: false });
});

// 2027-01-01 is a Friday.
const WEEK: Record<string, number> = { '2026-12-28': 1700, '2026-12-29': 0, '2026-12-30': 1999, '2026-12-31': 1900, '2027-01-01': 1157 };

test('the week runs from Monday to Sunday, across a new year, and each day has its state', () => {
  const week = weekOf('2026-12-30', '2027-01-01', 1900, (key) => WEEK[key]);
  assert.deepEqual(week.map((day) => day.dateKey.slice(5)), ['12-28', '12-29', '12-30', '12-31', '01-01', '01-02', '01-03']);
  assert.deepEqual(week.map((day) => day.state), ['kept', 'nothing', 'over', 'kept', 'going', 'ahead', 'ahead']);
  assert.equal(week[4].level, 1157 / 1900);
  assert.equal(week[5].calories, null);
});

test('today over its goal shows over, and a day not loaded yet shows nothing', () => {
  assert.equal(weekOf('2027-01-01', '2027-01-01', 1000, (key) => WEEK[key])[4].state, 'over');
  assert.deepEqual(weekOf('2026-06-10', '2027-01-01', 1900, () => undefined).map((day) => day.state), Array(7).fill('nothing'));
});

test('a date names its year only when it is long ago, not just across a new year', () => {
  assert.equal(yearOf('2026-12-30', '2027-01-01'), '');
  assert.equal(yearOf('2026-02-01', '2027-01-01'), ', 2026');
});

test('food added and deleted here changes only its day, and ends at exactly nothing', () => {
  const days = [{ dateKey: 'a', calories: 0, protein: 3 }, { dateKey: 'b', calories: 500, protein: 9 }];
  assert.deepEqual(addCalories(days, 'b', 120), [days[0], { dateKey: 'b', calories: 620, protein: 9 }]);
  const there = addCalories(addCalories(addCalories(days, 'a', 0.1), 'a', 0.2), 'a', -0.3);
  assert.equal(there[0].calories, 0);
  assert.deepEqual(addCalories(days, 'c', 5), days);
});

function luminance(hex: HexColor): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: HexColor, b: HexColor) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('words on the tanks are readable above and below the level, in every theme', () => {
  for (const mode of ['light', 'dark'] as ThemeMode[]) {
    for (const theme of [PALETTES[mode], MATERIAL_PALETTES[mode], paletteFromSeed(mode, '#9A6B2F')]) {
      const tint = tintOf(mode, FOOD, theme);
      for (const { empty, fill, ink } of tankLooks(tint, mode, theme)) {
        for (const under of [empty, fill]) assert.ok(contrast(ink, under) >= 4.5, `${mode}: ${ink} on ${under} is ${contrast(ink, under).toFixed(2)}`);
        assert.notEqual(empty, fill);
      }
      // "27 g over" and the "!" of a day that is over.
      assert.ok(contrast(theme.canvas, theme.miss) >= 4.5);
      assert.ok(contrast(theme.miss, tint.stage) >= 4.5);
      assert.notEqual(faintOn(tint, theme), tint.stage);
    }
  }
});

test('the widest line decides for all of them', () => {
  const line = (eaten: string, goal: string) => [{ text: eaten, size: 27 }, { text: ` / ${goal} g`, size: 14 }];
  assert.ok(fitOf([line('57', '140'), line('156', '200'), line('33', '60')], 98) > 1);
  const narrow = fitOf([line('57', '140'), line('156', '200')], 74);
  assert.ok(narrow < 1);
  assert.equal(narrow, fitOf([line('156', '200')], 74));
});

test('a number shrinks to its room and never grows past its size', () => {
  assert.equal(numberSize('743', 190, 62), 62);
  assert.equal(numberSize('1,743', 190, 62), 62);
  assert.ok(numberSize('12,743', 150, 62) < 55);
});
