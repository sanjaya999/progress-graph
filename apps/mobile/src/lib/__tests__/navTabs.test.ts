import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';

import { BAR_TABS, MODULE_ROUTES, profileGroups } from '../navTabs.ts';

test('the four permanent destinations appear in reading order', () => {
  assert.deepEqual(BAR_TABS.map((tab) => tab.title), ['Overview', 'Plans', 'Analytics', 'Profile']);
  assert.deepEqual(BAR_TABS.map((tab) => tab.name), ['index', 'plans', 'analytics', 'profile']);
});

test('all six module paths remain routable outside the visible bar', () => {
  assert.deepEqual([...MODULE_ROUTES].sort(), ['chat', 'files', 'gym', 'nutrition', 'phone', 'vault']);
  for (const route of [...BAR_TABS.map((tab) => tab.name), ...MODULE_ROUTES]) {
    assert.ok(existsSync(new URL(`../../../app/(tabs)/${route}.tsx`, import.meta.url)), route);
  }
});

test('Profile offers every Android module once when signed in', () => {
  assert.deepEqual(profileGroups({ android: true, online: true }), [
    { title: 'Health & fitness', modules: ['gym', 'nutrition'] },
    { title: 'Digital wellbeing', modules: ['phone'] },
    { title: 'Personal', modules: ['vault', 'files'] },
    { title: 'Assistant', modules: ['chat'] },
  ]);
});

test('offline profiles keep local modules and iOS omits Screen time', () => {
  const available = (android: boolean, online: boolean) =>
    profileGroups({ android, online }).flatMap((group) => group.modules);
  assert.deepEqual(available(true, false), ['gym', 'nutrition', 'phone', 'vault']);
  assert.deepEqual(available(false, true), ['gym', 'nutrition', 'vault', 'files', 'chat']);
  assert.deepEqual(available(false, false), ['gym', 'nutrition', 'vault']);
});
