import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAR_ICON, barLayout } from '../barLayout.ts';

const INNER = 342;
const LABELS = [42, 37, 31, 62, 62];

test('the tabs fill the bar exactly, whichever is chosen', () => {
  for (const active of LABELS.keys()) {
    const { cells, left, right } = barLayout(INNER, LABELS, active);
    assert.ok(Math.abs(cells.reduce((sum, width) => sum + width, 0) - INNER) < 1e-9);
    assert.ok(left >= 0 && right <= INNER + 1e-9);
    assert.ok(Math.abs(right - left - cells[active]) < 1e-9);
  }
});

test('the pill holds its own icon and no other', () => {
  for (const active of LABELS.keys()) {
    const { icons, left, right } = barLayout(INNER, LABELS, active);
    icons.forEach((x, index) => {
      const inside = x >= left && x + BAR_ICON <= right;
      assert.equal(inside, index === active, `icon ${index} with tab ${active} chosen`);
    });
  }
});

test('icons keep their order and never touch', () => {
  for (const active of LABELS.keys()) {
    const { icons } = barLayout(INNER, LABELS, active);
    for (let index = 1; index < icons.length; index++) assert.ok(icons[index] - icons[index - 1] > BAR_ICON);
  }
});

test('a very long name leaves every other tab wide enough to press', () => {
  const { cells } = barLayout(280, [400, 30, 30, 30, 30], 0);
  for (const width of cells.slice(1)) assert.ok(width >= 44);
});
