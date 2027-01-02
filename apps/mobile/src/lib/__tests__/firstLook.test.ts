import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startsWithWallpaper } from '../firstLook.ts';

const fresh = { os: 'android', apiLevel: 34, stored: null, traces: [] };

test('a new install takes the wallpaper colors', () => {
  assert.equal(startsWithWallpaper(fresh), true);
  assert.equal(startsWithWallpaper({ ...fresh, traces: ['pg.materialYou'] }), true);
});

test('a phone the app was used on keeps what it had, also if the switch was never touched', () => {
  for (const trace of ['pg.user', 'pg.theme', 'pg.outbox', 'pg.readCache.index', 'pg.widgetConfig:3', 'pg.token', 'SQLite', 'offline']) {
    assert.equal(startsWithWallpaper({ ...fresh, traces: [trace] }), false, trace);
  }
  assert.equal(startsWithWallpaper({ ...fresh, traces: null }), false);
});

test('the switch counts once it was touched', () => {
  assert.equal(startsWithWallpaper({ ...fresh, stored: 'false' }), false);
  assert.equal(startsWithWallpaper({ ...fresh, stored: 'true', traces: ['pg.user'] }), true);
  assert.equal(startsWithWallpaper({ ...fresh, stored: 'true', apiLevel: 29 }), true);
});

test('without wallpaper colors nothing changes', () => {
  assert.equal(startsWithWallpaper({ ...fresh, apiLevel: 30 }), false);
  assert.equal(startsWithWallpaper({ ...fresh, os: 'ios', apiLevel: NaN }), false);
});
