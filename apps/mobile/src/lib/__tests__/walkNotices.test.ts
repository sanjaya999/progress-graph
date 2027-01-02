import assert from 'node:assert/strict';
import { test } from 'node:test';

import { noticeOf, noticesOf, recorderWord } from '../walk/notices.ts';
import type { NoticeFacts } from '../walk/notices.ts';

const ALLOWED = { location: 'fine', locationEnabled: true, hasStepSensor: true, activityRecognition: true } as const;
const WALKING = { status: 'recording', gpsQuality: 'good', locationEnabled: true, approximateOnly: false, batterySaver: false } as const;
const ready: NoticeFacts = { isReady: true, permissions: ALLOWED, walk: null, hasNoRoute: false, isMapMissing: false, isMapNew: false };
const live: NoticeFacts = { ...ready, isReady: false, walk: WALKING };
const ids = (facts: NoticeFacts) => noticesOf(facts).map(({ id }) => id);

test('nothing is said when nothing is wrong', () => {
  assert.equal(noticeOf(ready), null);
  assert.equal(noticeOf(live), null);
  assert.equal(noticeOf({ ...ready, permissions: null }), null);
});

test('everything wrong at once: one at a time, the most important first', () => {
  const all: NoticeFacts = {
    isReady: false, permissions: ALLOWED, hasNoRoute: false, isMapMissing: true, isMapNew: true,
    walk: { status: 'auto_paused', gpsQuality: 'weak', locationEnabled: true, approximateOnly: true, batterySaver: true, backgroundRestricted: true, usingGpsFallback: true, storageFull: true },
  };
  assert.deepEqual(ids(all), ['storage', 'approximate', 'background', 'gps', 'map', 'still', 'battery', 'fallback', 'credit']);
  assert.equal(noticeOf(all)?.text, 'Storage is full');
  assert.equal(noticeOf(all, new Set(['storage', 'approximate']))?.id, 'background');
});

test('before the start the phone’s permissions count, while recording what the recorder says', () => {
  assert.equal(noticeOf({ ...ready, permissions: { ...ALLOWED, location: 'none', activityRecognition: false } })?.act, 'allowLocation');
  assert.deepEqual(ids({ ...ready, permissions: { ...ALLOWED, location: 'none', locationEnabled: false } }), ['off', 'denied']);
  assert.equal(noticeOf({ ...ready, permissions: { ...ALLOWED, location: 'coarse' } })?.act, 'openApp');
  assert.equal(noticeOf({ ...ready, permissions: { ...ALLOWED, activityRecognition: false } })?.act, 'allowSteps');
  assert.equal(noticeOf({ ...ready, permissions: { ...ALLOWED, hasStepSensor: false, activityRecognition: false } }), null, 'a phone without a counter is not asked');
  assert.equal(noticeOf({ ...live, permissions: { ...ALLOWED, activityRecognition: false } }), null);
  assert.equal(noticeOf({ ...live, walk: { ...WALKING, status: 'permission_lost', locationEnabled: false } })?.act, 'allowLocation');
  assert.equal(noticeOf({ ...live, walk: { ...WALKING, locationEnabled: false, gpsQuality: 'none' } })?.act, 'openLocation');
});

test('a walk without GPS says that steps and time count', () => {
  assert.equal(noticeOf({ ...live, hasNoRoute: true, walk: { ...WALKING, gpsQuality: 'none' } })?.text, 'No route yet');
  assert.equal(noticeOf({ ...live, walk: { ...WALKING, gpsQuality: 'none' } })?.text, 'Waiting for GPS');
  assert.equal(noticeOf({ ...live, walk: { ...WALKING, gpsQuality: 'weak' } })?.text, 'Weak GPS');
});

test('no internet leads to the offline maps, and outranks standing still', () => {
  assert.equal(noticeOf({ ...live, isMapMissing: true, walk: { ...WALKING, status: 'auto_paused' } })?.act, 'openMaps');
  assert.equal(noticeOf({ ...live, walk: { ...WALKING, status: 'auto_paused' } })?.text, 'You are standing still');
});

test('the word at the top', () => {
  assert.deepEqual([ready, live, { ...live, walk: { ...WALKING, status: 'paused' as const } }, { ...live, walk: { ...WALKING, status: 'auto_paused' as const } }].map(recorderWord), ['', 'Walking', 'Paused', 'Paused by itself']);
});
