import assert from 'node:assert/strict';
import { test } from 'node:test';

import { estimateStepCalories, estimateWalkCalories } from '../walk/calories.ts';
import { decodeRoute, deserializeWalk, encodeRoute, serializeWalk } from '../walk/codec.ts';
import {
  bestEfforts,
  cleanTrack,
  computeElevation,
  defaultWalkTitle,
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatTime12h,
  formatWalkClock,
  haversineM,
  rollingPaceSecPerKm,
  simplifyForDrawing,
  summarizeTrack,
  trimRoutePrivacy,
  walkStreak,
} from '../walk/math.ts';
import { createWalkQueue } from '../walk/queue.ts';
import { mergeDaySteps, mergeWalkFeed, nonWalkSteps } from '../walk/steps.ts';
import { WALK_FORMAT_VERSION } from '../walk/types.ts';
import type { CleanPoint, RawTrackPoint, WalkRecord } from '../walk/types.ts';

// Public park coordinates (Central Park, NYC — never a real person's location).
const BASE_LAT = 40.7812;
const BASE_LNG = -73.9665;
const START_MS = Date.UTC(2026, 5, 15, 12, 0, 0);

/** Generates a synthetic walking track moving north at ~1.4 m/s (5.04 km/h). */
function makeStraightTrack(seconds: number, options?: { pauseAt?: number; pauseLen?: number; climbM?: number }): CleanPoint[] {
  const pts: CleanPoint[] = [];
  const dLatPerSec = 1.4 / 111_111;
  let lat = BASE_LAT;
  let segment = 0;
  let timeMs = START_MS;
  for (let s = 0; s < seconds; s++) {
    if (options?.pauseAt !== undefined && s === options.pauseAt) {
      timeMs += (options.pauseLen ?? 60) * 1000;
      segment++;
      // Jump 200 m during pause to verify pause breaks never add distance.
      lat += 200 / 111_111;
    }
    const alt = options?.climbM ? 20 + (options.climbM * s) / Math.max(1, seconds - 1) : 25;
    pts.push({ lat, lng: BASE_LNG, timeMs, altitudeM: Math.round(alt * 10) / 10, segment });
    lat += dLatPerSec;
    timeMs += 1000;
  }
  return pts;
}

test('haversine computes known ~1 km north step accurately', () => {
  const d = haversineM(BASE_LAT, BASE_LNG, BASE_LAT + 1000 / 111_195, BASE_LNG);
  assert.ok(Math.abs(d - 1000) < 2, `expected ~1000 m, got ${d}`);
});

test('cleanTrack drops poor accuracy, impossible spikes, stationary drift, and splits on pause', () => {
  const raw: RawTrackPoint[] = [
    { lat: BASE_LAT, lng: BASE_LNG, timeMs: START_MS, accuracyM: 8, altitudeM: 30 },
    // Poor accuracy: must be dropped.
    { lat: BASE_LAT + 0.001, lng: BASE_LNG, timeMs: START_MS + 1000, accuracyM: 80, altitudeM: 30 },
    // Impossible 500 m jump in 1 second: must be dropped.
    { lat: BASE_LAT + 0.0045, lng: BASE_LNG, timeMs: START_MS + 2000, accuracyM: 6, altitudeM: 30 },
    // Stationary drift (0.5 m over 10 s): must be dropped.
    { lat: BASE_LAT + 0.000004, lng: BASE_LNG, timeMs: START_MS + 12_000, accuracyM: 10, speedMps: 0.05, altitudeM: 30 },
    // Legitimate walk 14 m north over 10 s (1.4 m/s).
    { lat: BASE_LAT + 14 / 111_111, lng: BASE_LNG, timeMs: START_MS + 22_000, accuracyM: 6, speedMps: 1.4, altitudeM: 31 },
    // Paused point: must be dropped and trigger a new segment.
    { lat: BASE_LAT + 50 / 111_111, lng: BASE_LNG, timeMs: START_MS + 40_000, accuracyM: 5, paused: true },
    // Resumed 100 m further north.
    { lat: BASE_LAT + 114 / 111_111, lng: BASE_LNG, timeMs: START_MS + 60_000, accuracyM: 6, altitudeM: 32 },
    // Another 14 m north over 10 s.
    { lat: BASE_LAT + 128 / 111_111, lng: BASE_LNG, timeMs: START_MS + 70_000, accuracyM: 6, altitudeM: 32 },
  ];

  const cleaned = cleanTrack(raw);
  assert.equal(cleaned.length, 4);
  assert.equal(cleaned[0].segment, 0);
  assert.equal(cleaned[1].segment, 0);
  assert.equal(cleaned[2].segment, 1);
  assert.equal(cleaned[3].segment, 1);

  const summary = summarizeTrack(cleaned, { steps: 40, weightKg: 70 });
  // Distance should only be ~28 m (14 m + 14 m), never including the 100 m pause gap.
  assert.ok(Math.abs(summary.distanceM - 28) < 2, `expected ~28 m, got ${summary.distanceM}`);
  // Moving time should be 22 s + 10 s = 32 s, elapsed 70 s.
  assert.equal(summary.movingMs, 32_000);
  assert.equal(summary.elapsedMs, 70_000);
});

test('elevation smoothing ignores GPS jitter while counting real climb', () => {
  // Flat walk with ±2 m random-looking GPS altitude noise -> 0 m climb.
  const noisyFlat: CleanPoint[] = Array.from({ length: 30 }, (_, i) => ({
    lat: BASE_LAT + (i * 2) / 111_111,
    lng: BASE_LNG,
    timeMs: START_MS + i * 1000,
    altitudeM: 50 + (i % 2 === 0 ? 1.8 : -1.8),
    segment: 0,
  }));
  assert.equal(computeElevation(noisyFlat).gainM, 0);

  // Steady 30 m climb with ±1.5 m noise.
  const hill: CleanPoint[] = Array.from({ length: 60 }, (_, i) => ({
    lat: BASE_LAT + (i * 2) / 111_111,
    lng: BASE_LNG,
    timeMs: START_MS + i * 1000,
    altitudeM: 50 + (i / 59) * 30 + (i % 2 === 0 ? 1.5 : -1.5),
    segment: 0,
  }));
  const { gainM, lossM } = computeElevation(hill);
  assert.ok(gainM >= 26 && gainM <= 32, `expected ~30 m climb, got ${gainM}`);
  assert.equal(lossM, 0);
});

test('splits per km and rolling pace match synthetic 2.4 km walk', () => {
  // 1715 s * 1.4 m/s = ~2400 m -> two 1 km splits + one ~400 m partial split.
  const track = makeStraightTrack(1715, { climbM: 24 });
  const summary = summarizeTrack(track, { steps: 3200, weightKg: 70 });

  assert.equal(summary.splits.length, 3);
  assert.equal(summary.splits[0].distanceM, 1000);
  assert.equal(summary.splits[1].distanceM, 1000);
  assert.ok(summary.splits[2].distanceM >= 390 && summary.splits[2].distanceM <= 410);
  // 1.4 m/s => ~714 s/km (11:54 /km).
  assert.ok(Math.abs(summary.splits[0].paceSecPerKm - 714) < 5);
  assert.ok(summary.avgPaceSecPerKm !== null && Math.abs(summary.avgPaceSecPerKm - 714) < 5);

  const rolling = rollingPaceSecPerKm(track, 20);
  assert.ok(rolling !== null && Math.abs(rolling - 714) < 5);
});

test('route codec round-trips exactly for drawing and figures, and stays compact for 1h and 3h walks', () => {
  const oneHour = makeStraightTrack(3600, { pauseAt: 1800, pauseLen: 120, climbM: 45 });
  // Add a few points with null altitude to verify mixed altitude handling.
  oneHour[10] = { ...oneHour[10], altitudeM: null };
  oneHour[11] = { ...oneHour[11], altitudeM: null };

  const encoded1h = encodeRoute(oneHour);
  const decoded1h = decodeRoute(encoded1h);
  assert.equal(decoded1h.length, oneHour.length);
  assert.equal(decoded1h[10].altitudeM, null);
  assert.equal(decoded1h[1800].segment, 1);

  const origSummary = summarizeTrack(oneHour, { steps: 6500, weightKg: 72 });
  const decSummary = summarizeTrack(decoded1h, { steps: 6500, weightKg: 72 });
  assert.ok(Math.abs(origSummary.distanceM - decSummary.distanceM) < 0.5);
  assert.equal(origSummary.movingMs, decSummary.movingMs);
  assert.equal(origSummary.elapsedMs, decSummary.elapsedMs);
  assert.equal(origSummary.elevationGainM, decSummary.elevationGainM);
  assert.equal(origSummary.caloriesKcal, decSummary.caloriesKcal);
  assert.equal(origSummary.splits.length, decSummary.splits.length);

  // Check 1-hour and 3-hour encoded sizes stay compact.
  const threeHour = makeStraightTrack(10_800, { pauseAt: 5400, pauseLen: 180, climbM: 120 });
  const encoded3h = encodeRoute(threeHour);
  assert.ok(encoded1h.length < 30_000, `1h walk too large: ${encoded1h.length} chars`);
  assert.ok(encoded3h.length < 90_000, `3h walk too large: ${encoded3h.length} chars`);

  // Walk serialization round-trip.
  const walk: WalkRecord = {
    version: WALK_FORMAT_VERSION,
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Morning walk',
    startedAt: oneHour[0].timeMs,
    endedAt: oneHour[oneHour.length - 1].timeMs,
    dateKey: '2026-06-15',
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: origSummary.distanceM,
    movingMs: origSummary.movingMs,
    elapsedMs: origSummary.elapsedMs,
    avgPaceSecPerKm: origSummary.avgPaceSecPerKm,
    elevationGainM: origSummary.elevationGainM,
    elevationLossM: origSummary.elevationLossM,
    steps: origSummary.steps,
    caloriesKcal: origSummary.caloriesKcal,
    weightKg: 72,
    routeEncoded: encoded1h,
    updatedAt: START_MS + 4_000_000,
    deletedAt: null,
  };
  const json = JSON.stringify(serializeWalk(walk));
  const parsed = deserializeWalk(JSON.parse(json));
  assert.equal(parsed.id, walk.id);
  assert.equal(parsed.distanceM, walk.distanceM);
  assert.equal(parsed.routeEncoded, walk.routeEncoded);
  assert.equal(parsed.updatedAt, walk.updatedAt);
  assert.equal(parsed.deletedAt, null);
});

test('ACSM net calorie estimates require body weight and increase with climb', () => {
  assert.equal(estimateWalkCalories({ distanceM: 5000, movingMs: 3_600_000, elevationGainM: 0, weightKg: null }), null);
  assert.equal(estimateStepCalories(5000, null), null);

  // 5 km flat at 70 kg: net O2 = 0.1 * 5000 = 500 mL/kg -> 500 * 70 / 200 = 175 kcal.
  const flat = estimateWalkCalories({ distanceM: 5000, movingMs: 3_600_000, elevationGainM: 0, weightKg: 70 });
  assert.equal(flat, 175);

  // Adding 200 m climb increases net calories noticeably.
  const hilly = estimateWalkCalories({ distanceM: 5000, movingMs: 3_600_000, elevationGainM: 200, weightKg: 70 });
  assert.ok(hilly !== null && hilly > flat! + 100);

  // 10,000 steps at 70 kg => ~259 kcal net.
  const stepKcal = estimateStepCalories(10_000, 70);
  assert.ok(stepKcal !== null && stepKcal >= 250 && stepKcal <= 270);
});

test('simplifyForDrawing caps huge 2-hour tracks and trimRoutePrivacy hides first and last 200 m', () => {
  // 2-hour zig-zag walk (7,200 points).
  const pts: CleanPoint[] = Array.from({ length: 7200 }, (_, i) => ({
    lat: BASE_LAT + (i * 1.3) / 111_111,
    lng: BASE_LNG + Math.sin(i / 40) * 0.0005,
    timeMs: START_MS + i * 1000,
    altitudeM: 20,
    segment: 0,
  }));
  const simplified = simplifyForDrawing(pts, 0.00004, 300);
  assert.ok(simplified.length <= 300 && simplified.length >= 20);
  assert.deepEqual(simplified[0], pts[0]);
  assert.deepEqual(simplified[simplified.length - 1], pts[pts.length - 1]);

  // 1 km walk trimmed by 200 m on each end leaves ~600 m.
  const kmWalk = makeStraightTrack(715); // ~1000 m
  const trimmed = trimRoutePrivacy(kmWalk, 200);
  const trimmedSummary = summarizeTrack(trimmed, { steps: 0, weightKg: null });
  assert.ok(trimmedSummary.distanceM >= 580 && trimmedSummary.distanceM <= 620);

  // Short 300 m walk cannot be safely trimmed -> empty.
  const shortWalk = makeStraightTrack(215);
  assert.equal(trimRoutePrivacy(shortWalk, 200).length, 0);
});

test('step merging never double-counts and external walks deduplicate by package, id and overlap', () => {
  const ownWalk: WalkRecord = {
    version: WALK_FORMAT_VERSION,
    id: 'walk-1',
    title: 'Morning walk',
    startedAt: START_MS,
    endedAt: START_MS + 1_800_000,
    dateKey: '2026-06-15',
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: 2500,
    movingMs: 1_800_000,
    elapsedMs: 1_800_000,
    avgPaceSecPerKm: 720,
    elevationGainM: 10,
    elevationLossM: 5,
    steps: 3200,
    caloriesKcal: 100,
    weightKg: 70,
    routeEncoded: null,
    updatedAt: START_MS + 1_800_000,
    deletedAt: null,
  };

  // Health Connect reports 8,000 steps (already includes the 3,200 walk steps) -> total stays 8,000.
  const hcDay = mergeDaySteps({
    dateKey: '2026-06-15',
    healthConnectSteps: 8000,
    healthConnectDistanceM: 6000,
    sensorSteps: 7500,
    appWalks: [ownWalk],
  });
  assert.equal(hcDay?.steps, 8000);
  assert.equal(hcDay?.source, 'health_connect');
  assert.equal(nonWalkSteps(8000, [ownWalk]), 4800);

  // Without Health Connect, sensor reports 5,000 -> total is 5,000 (not 8,200).
  const sensorDay = mergeDaySteps({
    dateKey: '2026-06-15',
    healthConnectSteps: null,
    healthConnectDistanceM: null,
    sensorSteps: 5000,
    appWalks: [ownWalk],
  });
  assert.equal(sensorDay?.steps, 5000);
  assert.equal(sensorDay?.source, 'sensor');

  // External walks deduplication.
  const feed = mergeWalkFeed({
    ownWalks: [ownWalk],
    ownPackageName: 'com.sanjaya.progressgraph',
    weightKg: 70,
    externalWalks: [
      // Same app package -> ignored.
      {
        externalId: 'hc-own',
        title: 'Morning walk',
        sourceApp: 'com.sanjaya.progressgraph',
        startedAt: START_MS + 3_600_000,
        endedAt: START_MS + 5_400_000,
        dateKey: '2026-06-15',
        distanceM: 2000,
        steps: 2500,
        route: [],
      },
      // Overlaps our own walk -> ignored.
      {
        externalId: 'hc-overlap',
        title: 'Strava walk',
        sourceApp: 'com.strava',
        startedAt: START_MS + 100_000,
        endedAt: START_MS + 1_700_000,
        dateKey: '2026-06-15',
        distanceM: 2400,
        steps: 3100,
        route: [],
      },
      // Distinct afternoon walk from another app -> kept!
      {
        externalId: 'hc-strava-2',
        title: 'Afternoon walk',
        sourceApp: 'com.strava',
        startedAt: START_MS + 14_400_000,
        endedAt: START_MS + 16_200_000,
        dateKey: '2026-06-15',
        distanceM: 3100,
        steps: 4000,
        route: [],
      },
    ],
  });
  assert.equal(feed.length, 2);
  assert.equal(feed[0].id, 'hc:hc-strava-2');
  assert.equal(feed[0].source, 'health_connect');
  assert.equal(feed[1].id, 'walk-1');
});

test('bestEfforts and walkStreak compute correctly', () => {
  const daily = {
    '2026-06-12': 8500,
    '2026-06-13': 9200,
    '2026-06-14': 10100,
    '2026-06-15': 4000, // today not finished yet -> streak still 3
  };
  assert.equal(walkStreak(daily, 8000, '2026-06-15'), 3);
  assert.equal(walkStreak({ ...daily, '2026-06-15': 8100 }, 8000, '2026-06-15'), 4);

  const efforts = bestEfforts([], daily);
  assert.equal(efforts.mostStepsDay, 10100);
  assert.equal(efforts.longestWalkM, null);
});

test('walk sync queue folds renames, drops unsent deletes, keeps tombstones, and ignores external walks', async () => {
  let stored: string | null = null;
  const queue = createWalkQueue({
    read: async () => stored,
    write: async (v) => { stored = v; },
  });
  await queue.attach('user-1');

  const appWalk: WalkRecord = {
    version: WALK_FORMAT_VERSION,
    id: 'w-1',
    title: 'Morning walk',
    startedAt: START_MS,
    endedAt: START_MS + 600_000,
    dateKey: '2026-06-15',
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: 900,
    movingMs: 600_000,
    elapsedMs: 600_000,
    avgPaceSecPerKm: 667,
    elevationGainM: 0,
    elevationLossM: 0,
    steps: 1200,
    caloriesKcal: 32,
    weightKg: 70,
    routeEncoded: null,
    updatedAt: START_MS + 600_000,
    deletedAt: null,
  };
  const hcWalk: WalkRecord = { ...appWalk, id: 'hc:ext', source: 'health_connect', sourceApp: 'com.strava' };

  await queue.enqueueUpsert(hcWalk);
  assert.equal(queue.pendingCount(), 0);

  await queue.enqueueUpsert(appWalk);
  await queue.enqueueUpsert({ ...appWalk, title: 'Park loop', updatedAt: START_MS + 700_000 });
  assert.equal(queue.pendingCount(), 1);
  assert.equal(queue.entries()[0].op.kind, 'walk.upsert');

  // Deleting an unsent walk drops it without leaving a tombstone.
  await queue.enqueueDelete('w-1', START_MS + 800_000, false);
  assert.equal(queue.pendingCount(), 0);

  // Deleting a previously synced walk keeps a tombstone until transport confirms.
  await queue.enqueueDelete('w-synced', START_MS + 900_000, true);
  assert.equal(queue.pendingCount(), 1);
  assert.equal(queue.entries()[0].op.kind, 'walk.delete');

  const calls: string[] = [];
  const res = await queue.drain({
    upsertWalk: async (w) => { calls.push(`upsert:${w.id}`); },
    deleteWalk: async (id) => { calls.push(`delete:${id}`); },
  });
  assert.deepEqual(res, { sent: 1, remaining: 0 });
  assert.deepEqual(calls, ['delete:w-synced']);
});

test('formatting helpers use km, 12-hour AM/PM and plain estimate text', () => {
  assert.equal(formatDistanceKm(1234), '1.23 km');
  assert.equal(formatWalkClock(3_661_000), '1:01:01');
  assert.equal(formatWalkClock(65_000), '01:05');
  assert.equal(formatPace(605), '10:05 /km');
  assert.equal(formatCaloriesEstimate(214), '~214 kcal');
  assert.equal(formatCaloriesEstimate(null), '—');
  assert.match(formatTime12h(new Date(2026, 5, 15, 14, 5).getTime()), /^2:05 PM$/);
  assert.match(formatTime12h(new Date(2026, 5, 15, 0, 9).getTime()), /^12:09 AM$/);
  assert.equal(defaultWalkTitle(new Date(2026, 5, 15, 8, 0).getTime()), 'Morning walk');
});
