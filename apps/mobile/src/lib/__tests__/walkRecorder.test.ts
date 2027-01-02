import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { computeWalkMetrics, createLiveElevationGain, createLiveTrack, formatCaloriesEstimate, formatPace, formatWalkClock, formatWalkSteps, rollingPaceSecPerKm } from '../walk/math.ts';
import { hasWalked } from '../walk/ready.ts';
import { catchUp, isSavedAlready, isStopped, joinPoints } from '../walk/recorder.ts';
import type { RawTrackPoint } from '../walk/types.ts';

// Central Park, a public place.
const START = Date.UTC(2026, 5, 15, 12, 0, 0);
const at = (sec: number, mps = 1.4): RawTrackPoint => ({ lat: 40.7812 + (sec * mps) / 111_195, lng: -73.9665, timeMs: START + sec * 1000, altitudeM: 25, accuracyM: 6, speedMps: mps });
const track = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => at(from + index));

describe('points that arrive from the recorder', () => {
  const held = track(0, 5);
  const more = track(5, 8);

  test('join the ones on the screen, in their place', () => {
    const { points, isOther } = joinPoints('a', held, { id: 'a', pointsFromIndex: 5, newPoints: more, totalPoints: 8 });
    assert.equal(isOther, false);
    assert.deepEqual(points, track(0, 8));
    assert.equal(held.length, 5, 'what was held stays as it was');
  });

  test('the first ones of a walk join nothing', () => {
    assert.deepEqual(joinPoints(null, [], { id: 'a', pointsFromIndex: 0, newPoints: more, totalPoints: 3 }).points, more);
  });

  test('without any, the same list stays, so nothing is measured anew', () => {
    assert.equal(joinPoints('a', held, { id: 'a', pointsFromIndex: 5, newPoints: [], totalPoints: 5 }).points, held);
  });

  test('a hole asks for the whole walk', () => {
    assert.equal(joinPoints('a', held, { id: 'a', pointsFromIndex: 7, newPoints: more, totalPoints: 10 }).points, null);
    assert.equal(joinPoints('a', held, { id: 'a', pointsFromIndex: 9, newPoints: [], totalPoints: 9 }).points, null);
  });

  test('ones that are already there change nothing', () => {
    assert.equal(joinPoints('a', held, { id: 'a', pointsFromIndex: 2, newPoints: track(2, 5), totalPoints: 5 }).points, held);
  });

  test('another walk never mixes with the one on the screen', () => {
    assert.deepEqual(joinPoints('a', held, { id: 'b', pointsFromIndex: 5, newPoints: more, totalPoints: 8 }), { points: null, isOther: true });
  });

  test('back from the background only what is new is added', () => {
    assert.deepEqual(catchUp('a', held, { id: 'a', pointsFromIndex: 5, newPoints: more, totalPoints: 8 }), track(0, 8));
    assert.equal(catchUp('a', held, { id: 'a', pointsFromIndex: 5, newPoints: [], totalPoints: 5 }), held);
    assert.equal(catchUp('a', held, null), null);
    assert.equal(catchUp('a', held, { id: 'b', pointsFromIndex: 5, newPoints: more, totalPoints: 8 }), null);
    assert.equal(catchUp('a', held, { id: 'a', pointsFromIndex: 4, newPoints: more, totalPoints: 7 }), null);
    assert.equal(catchUp(null, [], { id: 'a', pointsFromIndex: 0, newPoints: more, totalPoints: 3 }), null);
  });
});

test('a walk that was saved does not come back as one the phone cut off', () => {
  const saved = [{ id: 'a', movingMs: 600_000 }, { id: 'b', movingMs: 100 }];
  assert.equal(isSavedAlready({ id: 'a', movingMs: 600_000 }, saved), true);
  assert.equal(isSavedAlready({ id: 'a', movingMs: 601_000 }, saved), false, 'walked on since, so it stays');
  assert.equal(isSavedAlready({ id: 'c', movingMs: 0 }, saved), false);
  assert.equal(isSavedAlready({ id: 'c', movingMs: 0 }, []), false);
});

test('the clock stands still for both kinds of pause', () => {
  assert.deepEqual([undefined, 'recording', 'paused', 'auto_paused', 'permission_lost'].map((status) => isStopped(status as never)), [false, false, true, true, false]);
});

test('a walk may be thrown away only until 30 m or 40 steps', () => {
  assert.equal(hasWalked({ distanceM: 29.9, steps: 39 }), false);
  assert.equal(hasWalked({ distanceM: 30, steps: 0 }), true);
  assert.equal(hasWalked({ distanceM: 0, steps: 40 }), true);
});

test('the live figures come from the recorder, with the climb of the points so far', () => {
  const points = track(0, 300).map((point, sec) => ({ ...point, altitudeM: 25 + sec * 0.05 }));
  const liveTrack = createLiveTrack();
  const climb = createLiveElevationGain();
  let gain = 0;
  let cleaned = liveTrack([]);
  for (let count = 10; count <= 300; count += 10) {
    cleaned = liveTrack(points.slice(0, count));
    gain = climb(cleaned);
  }
  const live = computeWalkMetrics({ cleanedPoints: [], serviceDistanceM: 418.6, serviceMovingMs: 299_000, elevationGainM: gain, steps: 560, weightKg: 70, startedAt: START, endedAt: START + 300_000 });
  assert.equal(live.distanceM, 418.6);
  assert.equal(live.movingMs, 299_000);
  assert.equal(live.avgPaceSecPerKm, 714.3);
  assert.equal(live.steps, 560);
  assert.ok(gain > 8 && gain < 16, `climbed ${gain}`);
  const flat = computeWalkMetrics({ cleanedPoints: [], serviceDistanceM: 418.6, serviceMovingMs: 299_000, elevationGainM: 0, steps: 560, weightKg: 70, startedAt: START, endedAt: START + 300_000 });
  assert.ok(live.caloriesKcal! > flat.caloriesKcal!);
  const pace = rollingPaceSecPerKm(cleaned, 20)!;
  assert.ok(Math.abs(pace - 714) < 40, `pace now ${pace}`);
});

test('before anything was walked the figures are zero or a dash', () => {
  const live = computeWalkMetrics({ cleanedPoints: [], serviceDistanceM: 0, serviceMovingMs: 0, elevationGainM: 0, steps: 0, weightKg: null, startedAt: START, endedAt: START });
  assert.deepEqual([formatWalkClock(live.movingMs), formatPace(live.avgPaceSecPerKm), formatCaloriesEstimate(live.caloriesKcal), formatWalkSteps(live.steps, live.distanceM, true)], ['00:00', '— /km', '—', '0']);
  assert.equal(rollingPaceSecPerKm([], 20), null);
});
