import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAR_GAP, BAR_HEIGHT, BAR_ICON, BAR_INSET, BAR_NAME, BAR_PILL, barLayout } from '../barLayout.ts';

/** Phone widths, less the page's edges and the bar's own. */
const INNER = [320, 360, 390, 411, 512].map((width) => width - 32 - 2 * BAR_INSET);

test('the tabs share the bar, and the pill stands in the middle of each', () => {
  for (const inner of INNER) {
    for (const count of [3, 4, 5]) {
      const { cell, pill, lefts } = barLayout(inner, count);
      assert.ok(Math.abs(cell * count - inner) < 1e-9);
      lefts.forEach((left, index) => {
        assert.ok(Math.abs(left + pill / 2 - cell * (index + 0.5)) < 1e-9);
        assert.ok(left >= 0 && left + pill <= inner);
      });
      for (let index = 1; index < count; index++) assert.ok(lefts[index] >= lefts[index - 1] + pill, 'pills of neighbours never touch');
      assert.ok(pill > BAR_ICON + 16 && cell >= 48, 'room for the icon and for a thumb');
    }
  }
});

test('the longest name fits its tab, also with large text on a narrow phone', () => {
  for (const inner of INNER) {
    for (const count of [3, 4, 5]) {
      const { cell, name } = barLayout(inner, count);
      for (const phoneText of [1, 1.3, 2]) {
        const size = name.size * Math.min(phoneText, name.growth);
        // "Analytics" in bold is 4.5 times as wide as its letters are high.
        assert.ok(size * 4.5 < cell, `${size} in ${cell}`);
        assert.ok(size >= 11, 'and it stays readable');
        assert.ok(BAR_PILL.height + BAR_GAP + (size * 16) / BAR_NAME <= BAR_HEIGHT - 2 * BAR_INSET, 'and the bar is high enough');
      }
    }
  }
});
