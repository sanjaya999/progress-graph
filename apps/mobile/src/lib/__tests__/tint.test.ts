import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MATERIAL_PALETTES, PALETTES, themeTokens } from '../palette.ts';
import type { HexColor, ThemeMode } from '../palette.ts';
import { mix, openLook, paleLook, quietLook, quietOn, tintOf } from '../tint.ts';
import type { Look } from '../tint.ts';

const MODES: ThemeMode[] = ['light', 'dark'];
/** The collection colors, the gym splits and food, and the old red of collections made before. */
const NAMES = ['#111111', '#5E6C84', '#2F6F8F', '#3F7D5C', '#9A6B2F', '#9B4D4D', '#6B5B95'];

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

test('a collection has the colors of the approved picture', () => {
  const of = (hex: string) => {
    const { tone, onTone, stage } = tintOf('dark', hex, PALETTES.dark);
    return [tone, onTone, stage];
  };
  assert.deepEqual(of('#3F7D5C'), ['#65DC9F', '#003921', '#003921']);
  assert.deepEqual(of('#6B5B95'), ['#CDBDFF', '#3D1B72', '#362856']);
  assert.deepEqual(of('#111111'), ['#C6C6C6', '#303030', '#303030']);
});

test('words are readable on every part of a badge, in every theme', () => {
  for (const mode of MODES) {
    for (const theme of [PALETTES[mode], MATERIAL_PALETTES[mode]]) {
      for (const hex of [...NAMES, null]) {
        const { tone, onTone, stage, soft, onSoft } = tintOf(mode, hex, theme);
        const pairs: Array<[string, HexColor, HexColor]> = [
          ['tone on stage', tone, stage], ['onTone on tone', onTone, tone], ['onSoft on soft', onSoft, soft], ['ink on stage', theme.ink, stage],
        ];
        for (const [what, over, under] of pairs) {
          assert.ok(contrast(over, under) >= 4.5, `${mode} ${hex}: ${what} is ${contrast(over, under).toFixed(2)}`);
        }
      }
    }
  }
});

test('without a color of its own it is the theme, and the same object every time', () => {
  for (const nothing of [null, undefined, '', 'black', '#12345']) {
    const tint = tintOf('dark', nothing, PALETTES.dark);
    assert.equal(tint.tone, PALETTES.dark.primary);
    assert.equal(tint.stage, PALETTES.dark.stage);
    assert.equal(tint, tintOf('dark', null, PALETTES.dark));
  }
  assert.equal(tintOf('light', '#3f7d5c', PALETTES.light), tintOf('light', '#3F7D5C', PALETTES.light));
  assert.notEqual(tintOf('light', '#3F7D5C', PALETTES.light), tintOf('dark', '#3F7D5C', PALETTES.dark));
});

test('mix lays one color over another', () => {
  assert.equal(mix('#000000', '#FFFFFF', 0), '#000000');
  assert.equal(mix('#000000', '#FFFFFF', 1), '#FFFFFF');
  assert.equal(mix('#102030', '#304050', 0.5), '#203040');
});

/** The largest difference of a channel: the approved blue badge is as bright as its gray card, and only its hue sets it apart. */
const apart = (a: HexColor, b: HexColor) => Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));

test('badges on a card stand out from it and can be read, in every theme', () => {
  for (const mode of MODES) {
    for (const source of ['mono', 'material'] as const) {
      const { colors, surfaces } = themeTokens(mode, source);
      const card = surfaces.card as HexColor;
      const looks: Array<[string, Look]> = [['gray', quietLook(colors)], ...[null, ...NAMES].map((hex): [string, Look] => [String(hex), openLook(tintOf(mode, hex, colors), colors)])];
      for (const [name, { fill, ink }] of looks) {
        assert.ok(apart(fill, card) >= 12, `${mode} ${source} ${name}: ${fill} on ${card}`);
        assert.ok(contrast(ink, fill) >= 4.5, `${mode} ${source} ${name}: words at ${contrast(ink, fill).toFixed(2)}`);
      }
    }
  }
});

test('gray words can be read on every cover and graph card, and stay the theme\'s gray where that can', () => {
  for (const mode of MODES) {
    for (const theme of [PALETTES[mode], MATERIAL_PALETTES[mode]]) {
      assert.equal(quietOn(theme.stage, theme), theme.ink2);
      for (const hex of NAMES) {
        const { stage } = tintOf(mode, hex, theme);
        const gray = quietOn(stage, theme);
        assert.ok(contrast(gray, stage) >= 4.5, `${mode} ${hex}: ${contrast(gray, stage).toFixed(2)}`);
      }
    }
  }
});

test('the pale badge on a card can be read and told from the card, in every theme', () => {
  for (const mode of MODES) {
    for (const theme of [PALETTES[mode], MATERIAL_PALETTES[mode]]) {
      for (const hex of [...NAMES, null]) {
        const { fill, ink } = paleLook(tintOf(mode, hex, theme), theme);
        assert.ok(contrast(ink, fill) >= 4.5, `${mode} ${hex}: ${contrast(ink, fill).toFixed(2)}`);
        assert.notEqual(fill, theme.raised);
      }
    }
  }
});
