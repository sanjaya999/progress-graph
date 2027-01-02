import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MATERIAL_PALETTES,
  PALETTES,
  colorSource,
  harmonize,
  hueOf,
  paletteFromSeed,
  seedFrom,
  themeTokens,
} from '../palette.ts';
import type { ColorSource, HexColor, Palette, ThemeMode } from '../palette.ts';

const MODES: ThemeMode[] = ['light', 'dark'];
const SOURCES: ColorSource[] = ['mono', 'material', 'wallpaper'];
const LITERAL = /^(#[0-9A-F]{6}|rgba\(\d+,\s*\d+,\s*\d+,\s*(0|1|0?\.\d+)\))$/i;

/** android.R.color.system_* resources that exist on every Android 12+ (API 31) device. */
const API_31_SYSTEM_COLORS = new Set(
  [
    'accent1_100', 'accent1_200', 'accent1_600', 'accent1_800',
    'neutral1_10', 'neutral1_50', 'neutral1_100', 'neutral1_800', 'neutral1_900',
    'neutral2_100', 'neutral2_200', 'neutral2_700', 'neutral2_800',
  ].map((name) => `@android:color/system_${name}`),
);

function luminance(hex: HexColor): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: HexColor, b: HexColor): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('Material You is off unless switched on, and never applies outside Android', () => {
  assert.equal(colorSource(false, 'android', 34), 'mono');
  assert.equal(colorSource(true, 'ios', 34), 'mono');
  assert.equal(colorSource(true, 'web', 34), 'mono');
});

test('Android 12+ follows the wallpaper; older Android gets the static Material 3 palette', () => {
  assert.equal(colorSource(true, 'android', 30), 'material');
  assert.equal(colorSource(true, 'android', 31), 'wallpaper');
  assert.equal(colorSource(true, 'android', 36), 'wallpaper');
});

test('the default monochrome theme is black and white', () => {
  for (const mode of MODES) {
    const { colors, surfaces } = themeTokens(mode, 'mono');
    assert.deepEqual(colors, PALETTES[mode]);
    assert.equal(surfaces.canvas, mode === 'light' ? '#FFFFFF' : '#000000');
    assert.equal(surfaces.primary, mode === 'light' ? '#000000' : '#FFFFFF');
    assert.equal(surfaces.bar, mode === 'light' ? colors.sunken : colors.raised);
    for (const role of ['canvas', 'sheet', 'raised', 'sunken', 'primary'] as const) {
      assert.equal(surfaces[role], colors[role]);
    }
  }
});

test('below Android 12 every surface is a literal Material 3 color', () => {
  const light = themeTokens('light', 'material');
  const dark = themeTokens('dark', 'material');
  assert.equal(light.surfaces.primary, '#3B5BA9');
  assert.equal(dark.surfaces.primary, '#ADC6FF');
  for (const { surfaces } of [light, dark]) {
    for (const value of Object.values(surfaces)) assert.match(value, LITERAL);
  }
});

test('Android 12+ surfaces are wallpaper colors from the expected tones', () => {
  const light = themeTokens('light', 'wallpaper').surfaces;
  const dark = themeTokens('dark', 'wallpaper').surfaces;
  assert.equal(light.primary, '@android:color/system_accent1_600');
  assert.equal(dark.primary, '@android:color/system_accent1_200');
  assert.equal(light.bar, '@android:color/system_neutral2_100');
  assert.equal(dark.bar, '@android:color/system_neutral1_800');
  assert.equal(light.canvas, '@android:color/system_neutral1_10');
  assert.equal(dark.canvas, '@android:color/system_neutral1_900');
  for (const surfaces of [light, dark]) {
    for (const value of Object.values(surfaces)) assert.ok(API_31_SYSTEM_COLORS.has(value), value);
  }
});

test('colors handed to SVG charts and Lucide icons are always literal strings', () => {
  for (const mode of MODES) {
    for (const source of SOURCES) {
      for (const [token, value] of Object.entries(themeTokens(mode, source).colors)) {
        assert.match(value, LITERAL, `${mode}/${source}/${token}`);
      }
    }
  }
});

test('a card stands out from the page and its small text stays readable', () => {
  for (const mode of MODES) {
    for (const source of SOURCES) {
      const { colors, surfaces } = themeTokens(mode, source);
      assert.notEqual(surfaces.card, surfaces.canvas, `${mode}/${source}`);
      if (source !== 'wallpaper') assert.ok(contrast(colors.ink2, surfaces.card as HexColor) >= 4.5, `${mode}/${source} secondary ink`);
    }
  }
});

test('Material 3 ink and buttons stay readable', () => {
  for (const mode of MODES) {
    const colors = MATERIAL_PALETTES[mode];
    assert.ok(contrast(colors.ink, colors.canvas) >= 7, `${mode} ink on canvas`);
    assert.ok(contrast(colors.ink2, colors.raised) >= 4.5, `${mode} secondary ink on cards`);
    assert.ok(contrast(colors.onPrimary, colors.primary) >= 4.5, `${mode} button label`);
  }
});

const SEEDS: Record<string, HexColor> = {
  red: '#E53935',
  green: '#2E7D32',
  purple: '#7B1FA2',
  'neon yellow': '#FFFF00',
  black: '#000000',
  white: '#FFFFFF',
  gray: '#808080',
  'HyperOS teal': '#00897B',
};
const HEX = /^#[0-9A-F]{6}$/;

test('a wallpaper seed gives a full palette of literal colors in both modes', () => {
  for (const [name, seed] of Object.entries(SEEDS)) {
    for (const mode of MODES) {
      const colors = paletteFromSeed(mode, seed);
      assert.deepEqual(Object.keys(colors).sort(), Object.keys(PALETTES[mode]).sort());
      for (const [token, value] of Object.entries(colors)) {
        assert.match(value, HEX, `${name}/${mode}/${token}`);
      }
    }
  }
});

test('every wallpaper palette meets WCAG AA for text and buttons', () => {
  for (const [name, seed] of Object.entries(SEEDS)) {
    for (const mode of MODES) {
      const c = paletteFromSeed(mode, seed);
      const pairs: [string, HexColor, HexColor][] = [
        ['button label', c.onPrimary, c.primary],
        ['ink on canvas', c.ink, c.canvas],
        ['ink on sheets', c.ink, c.sheet],
        ['ink on inputs', c.ink, c.sunken],
        ['secondary ink on canvas', c.ink2, c.canvas],
        ['secondary ink on sheets', c.ink2, c.sheet],
      ];
      for (const [what, fg, bg] of pairs) {
        assert.ok(contrast(fg, bg) >= 4.5, `${name}/${mode} ${what}: ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}`);
      }
    }
  }
});

test('the wallpaper sets the hue: a red seed gives a red primary, a gray one a gray primary', () => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(paletteFromSeed('light', SEEDS.red).primary.slice(i, i + 2), 16));
  assert.ok(r > g + 40 && r > b + 40, 'red primary');
  for (const seed of [SEEDS.gray, SEEDS.black, SEEDS.white]) {
    const { primary } = paletteFromSeed('light', seed);
    assert.equal(primary.slice(1, 3), primary.slice(3, 5), primary);
    assert.equal(primary.slice(3, 5), primary.slice(5, 7), primary);
  }
});

const STATUSES = ['done', 'semi', 'miss'] as const;
const DEGREES = 180 / Math.PI;

/** Unsigned distance between two hues, in degrees. */
function hueGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * DEGREES;
}

function everyPalette(): [string, Palette][] {
  return MODES.flatMap((mode) => [
    [`mono/${mode}`, PALETTES[mode]] as [string, Palette],
    [`material/${mode}`, MATERIAL_PALETTES[mode]] as [string, Palette],
    ...Object.entries(SEEDS).map(([name, seed]) => [`${name}/${mode}`, paletteFromSeed(mode, seed)] as [string, Palette]),
  ]);
}

test('harmonize turns a hue toward the theme by half the gap, at most 15°, the short way round', () => {
  const at = (degrees: number) => degrees / DEGREES;
  assert.ok(Math.abs(harmonize(at(140), at(150)) * DEGREES - 145) < 1e-9);
  assert.ok(Math.abs(harmonize(at(145), at(102)) * DEGREES - 130) < 1e-9);
  assert.ok(Math.abs(harmonize(at(350), at(20)) * DEGREES - 365) < 1e-9);
  assert.ok(Math.abs(harmonize(at(27), at(27)) * DEGREES - 27) < 1e-9);
});

test('status text meets WCAG AA on every surface it is drawn on, in every palette', () => {
  for (const [name, c] of everyPalette()) {
    for (const token of STATUSES) {
      for (const surface of ['canvas', 'sheet', 'raised', 'sunken', 'missSoft'] as const) {
        const ratio = contrast(c[token], c[surface]);
        assert.ok(ratio >= 4.5, `${name} ${token} on ${surface}: ${c[token]} on ${c[surface]} is ${ratio.toFixed(2)}`);
      }
    }
  }
});

test('everything written on the ribbon meets WCAG AA, ahead and behind, in every palette', () => {
  for (const [name, c] of everyPalette()) {
    for (const surface of ['stage', 'missStage'] as const) {
      for (const token of ['ink', 'ink2', 'miss', ...(surface === 'stage' ? (['primary'] as const) : [])] as const) {
        const ratio = contrast(c[token], c[surface]);
        assert.ok(ratio >= 4.5, `${name} ${token} on ${surface}: ${c[token]} on ${c[surface]} is ${ratio.toFixed(2)}`);
      }
    }
  }
});

test('a colorful theme pulls each status hue toward its own by at most 15°', () => {
  const themes: [string, ThemeMode, Palette, HexColor][] = MODES.flatMap((mode) => [
    [`material/${mode}`, mode, MATERIAL_PALETTES[mode], MATERIAL_PALETTES[mode].primary] as [string, ThemeMode, Palette, HexColor],
    ...(['red', 'green', 'purple', 'neon yellow', 'HyperOS teal'] as const).map(
      (name) => [`${name}/${mode}`, mode, paletteFromSeed(mode, SEEDS[name]), SEEDS[name]] as [string, ThemeMode, Palette, HexColor],
    ),
  ]);
  for (const [name, mode, colors, source] of themes) {
    for (const token of STATUSES) {
      const base = hueOf(PALETTES[mode][token]);
      const moved = hueOf(colors[token]);
      // Two degrees of slack for rounding to 8-bit channels.
      assert.ok(hueGap(moved, base) <= 17, `${name} ${token} moved ${hueGap(moved, base).toFixed(1)}°`);
      if (hueGap(base, hueOf(source)) > 4) {
        assert.ok(hueGap(moved, hueOf(source)) < hueGap(base, hueOf(source)), `${name} ${token} turns toward the theme`);
      }
    }
  }
});

test('a gray wallpaper leaves the status colors at their own hues', () => {
  for (const mode of MODES) {
    for (const seed of [SEEDS.gray, SEEDS.black, SEEDS.white]) {
      const colors = paletteFromSeed(mode, seed);
      for (const token of [...STATUSES, 'missSoft'] as const) assert.equal(colors[token], PALETTES[mode][token]);
    }
  }
});

test('status colors keep their meaning: green, amber and red stay apart', () => {
  for (const [name, c] of everyPalette()) {
    assert.ok(hueGap(hueOf(c.done), hueOf(c.semi)) >= 30, `${name} done vs semi`);
    assert.ok(hueGap(hueOf(c.semi), hueOf(c.miss)) >= 30, `${name} semi vs miss`);
    assert.ok(hueGap(hueOf(c.done), hueOf(c.miss)) >= 60, `${name} done vs miss`);
  }
});

test('with a wallpaper seed every surface is a literal color, on any Android version', () => {
  for (const source of ['material', 'wallpaper'] as const) {
    for (const mode of MODES) {
      const { colors, surfaces } = themeTokens(mode, source, SEEDS.green);
      assert.deepEqual(colors, paletteFromSeed(mode, SEEDS.green));
      assert.equal(surfaces.primary, colors.primary);
      assert.equal(surfaces.canvas, colors.canvas);
      for (const value of Object.values(surfaces)) assert.match(value, HEX);
    }
  }
});

test('a wallpaper seed is ignored while Material You is off', () => {
  for (const mode of MODES) assert.deepEqual(themeTokens(mode, 'mono', SEEDS.red), themeTokens(mode, 'mono'));
});

test('the seed is the first colorful wallpaper swatch, else the main one', () => {
  assert.equal(seedFrom(['#777777', '#E53935', null]), '#E53935');
  assert.equal(seedFrom(['#2E7D32', '#E53935', null]), '#2E7D32');
  assert.equal(seedFrom(['#777777', null, null]), '#777777');
  assert.equal(seedFrom(['not a color', undefined, '#7B1FA2']), '#7B1FA2');
  assert.equal(seedFrom([]), null);
});
