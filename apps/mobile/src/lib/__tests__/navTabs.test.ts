import assert from 'node:assert/strict';
import { test } from 'node:test';

import { barTabs } from '../navTabs.ts';

const none = { gym: false, nutrition: false, screenTime: false, vault: false, documents: false, assistant: false };

test('with no modules on, the bar keeps its three fixed tabs', () => {
  assert.deepEqual(barTabs(none), ['index', 'plans', 'analytics']);
});

test('switched-on modules fill the bar when Gym and Nutrition are off', () => {
  assert.deepEqual(barTabs({ ...none, documents: true, assistant: true }), ['index', 'plans', 'files', 'chat', 'analytics']);
  assert.deepEqual(barTabs({ ...none, assistant: true }), ['index', 'plans', 'chat', 'analytics']);
});

test('never more than five tabs; later modules keep their header shortcut', () => {
  const all = { gym: true, nutrition: true, screenTime: true, vault: true, documents: true, assistant: true };
  assert.deepEqual(barTabs(all), ['index', 'plans', 'gym', 'nutrition', 'analytics']);
  assert.deepEqual(barTabs({ ...all, gym: false }), ['index', 'plans', 'nutrition', 'phone', 'analytics']);
});

test('the vault follows screen time in the bar', () => {
  assert.deepEqual(barTabs({ ...none, vault: true, documents: true }), ['index', 'plans', 'vault', 'files', 'analytics']);
  assert.deepEqual(barTabs({ ...none, screenTime: true, vault: true, assistant: true }), ['index', 'plans', 'phone', 'vault', 'analytics']);
});
