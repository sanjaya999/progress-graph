import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MATERIAL_PALETTES, PALETTES, colorSource, themeTokens } from '../palette.ts';
import type { ColorSource, HexColor, ThemeMode } from '../palette.ts';

const MODES: ThemeMode[] = ['light', 'dark'];
const SOURCES: ColorSource[] = ['mono', 'material', 'wallpaper'];
const LITERAL = /^(#[0-9A-F]{6}|rgba\(\d+,\s*\d+,\s*\d+,\s*(0|1|0?\.\d+)\))$/i;

/** android.R.color.system_* resources that exist on every Android 12+ (API 31) device. */
const API_31_SYSTEM_COLORS = new Set(
  [
    'accent1_100', 'accent1_200', 'accent1_600', 'accent1_800',
    'accent2_100', 'accent2_700',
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

test('the default monochrome theme is unchanged', () => {
  for (const mode of MODES) {
    const { colors, surfaces } = themeTokens(mode, 'mono');
    assert.deepEqual(colors, PALETTES[mode]);
    assert.equal(surfaces.canvas, mode === 'light' ? '#FFFFFF' : '#000000');
    assert.equal(surfaces.primary, mode === 'light' ? '#000000' : '#FFFFFF');
    assert.equal(surfaces.bar, colors.canvas);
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
  assert.equal(light.surfaces.indicator, '#DBE2F9');
  for (const { surfaces } of [light, dark]) {
    for (const value of Object.values(surfaces)) assert.match(value, LITERAL);
  }
});

test('Android 12+ surfaces are wallpaper colors from the expected tones', () => {
  const light = themeTokens('light', 'wallpaper').surfaces;
  const dark = themeTokens('dark', 'wallpaper').surfaces;
  assert.equal(light.primary, '@android:color/system_accent1_600');
  assert.equal(dark.primary, '@android:color/system_accent1_200');
  assert.equal(light.indicator, '@android:color/system_accent2_100');
  assert.equal(dark.indicator, '@android:color/system_accent2_700');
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

test('status colors keep their meaning under Material You', () => {
  for (const mode of MODES) {
    for (const token of ['done', 'semi', 'miss', 'doneSoft', 'semiSoft', 'missSoft'] as const) {
      assert.equal(MATERIAL_PALETTES[mode][token], PALETTES[mode][token]);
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
