import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BODIES, MUSCLES, outline } from '../body.ts';
import type { BodyView } from '../body.ts';

const views = Object.values(BODIES).flatMap((body) => [body.front, body.back]);

test('both bodies show every muscle, each once per side', () => {
  for (const body of Object.values(BODIES)) {
    const seen = new Set([...body.front.parts, ...body.back.parts].map((part) => part.muscle));
    assert.deepEqual([...seen].sort(), [...MUSCLES].sort());
  }
  for (const view of views) assert.equal(new Set(view.parts.map((part) => part.muscle)).size, view.parts.length);
});

test('every path is closed and every zoom point lies in the box', () => {
  for (const view of views) {
    for (const path of [view.still, ...view.parts.map((part) => part.path)]) assert.match(path, /^M[\d\sA-Za-z.,-]+Z$/);
    for (const part of view.parts) assert.ok(part.x > 0 && part.x < 220 && part.y > 0 && part.y < 412, part.muscle);
  }
});

test('the outline holds the still parts and every muscle, and is made once', () => {
  const view: BodyView = BODIES.man.front;
  assert.ok(outline(view).startsWith(view.still));
  for (const part of view.parts) assert.ok(outline(view).includes(part.path));
  assert.equal(outline(view), outline(view));
});
