import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatDateKey } from '../../../../../packages/core/src/periods.ts';
import { dayResult } from '../autoGoals.ts';
import { estimateStepCalories, estimateWalkCalories } from '../walk/calories.ts';
import { decodeRoute, deserializeWalk, encodeRoute, serializeWalk } from '../walk/codec.ts';
import { groundFacts } from '../walk/ground.ts';
import { enhanceDarkMapStyle } from '../walk/mapStyle.ts';
import {
  MAX_PREVIEW_POINTS,
  buildPreviewRoute,
  cleanTrack,
  computeElevation,
  computeWalkMetrics,
  createLiveElevationGain,
  createLiveTrack,
  defaultWalkTitle,
  evaluateShareRoute,
  fastestKmPace,
  formatCaloriesEstimate,
  formatWalkSteps,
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
  walkEnd,
} from '../walk/math.ts';
import { WalkRefused, createWalkQueue } from '../walk/queue.ts';
import {
  OPENFREEMAP_DEFAULT_MAX_ZOOM,
  OPENFREEMAP_MAX_BYTES,
  OPENFREEMAP_MAX_TILES,
  buildFallbackMapStyle,
  collectStyleFontStacks,
  countTilesForBounds,
  estimateDownloadBytes,
  formatBytesShort,
  parseTileJsonMaxZoom,
  pinTileJsonInStyle,
  validateOfflineSelection,
} from '../walk/offlineMath.ts';
import { READY_OFFER_NO_GPS_MS, hasWalked, isUsableReadyFix, shouldOfferStartWithoutGps } from '../walk/ready.ts';
import { mergeDaySteps, mergeWalkFeed, nonWalkSteps, splitStepsByWakingHours } from '../walk/steps.ts';
import { computeWalkGoalFacts, createWalkStore, resolveWalkWeight } from '../walk/storeCore.ts';
import type { WalkStoreBackend } from '../walk/storeCore.ts';
import { WALK_FORMAT_VERSION } from '../walk/types.ts';
import { paceClock } from '../walk/view.ts';
import type { CleanPoint, RawTrackPoint, SerializedWalkV1, WalkRecord } from '../walk/types.ts';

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

/** A walk due north at 1.4 m/s, one fix a second, from `fromM` metres north of the base. */
function northward(fromM: number, lengthM: number, atMs: number, over: Partial<RawTrackPoint> = {}): RawTrackPoint[] {
  return Array.from({ length: Math.round(lengthM / 1.4) + 1 }, (_, i) => ({
    lat: BASE_LAT + (fromM + i * 1.4) / 111_195,
    lng: BASE_LNG,
    timeMs: START_MS + atMs + i * 1000,
    accuracyM: 6,
    ...over,
  }));
}

/** Moves the fixes the way a phone's GPS does: an error that wanders over about 40 seconds. */
function wander(track: RawTrackPoint[], sigmaM: number, seed: number): RawTrackPoint[] {
  let state = seed;
  const random = () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const keep = Math.exp(-1 / 40);
  const fresh = Math.sqrt(1 - keep * keep) * sigmaM;
  let north = normal() * sigmaM;
  let east = normal() * sigmaM;
  return track.map((fix) => {
    north = north * keep + normal() * fresh;
    east = east * keep + normal() * fresh;
    return {
      ...fix,
      lat: fix.lat + north / 111_195,
      lng: fix.lng + east / (111_195 * Math.cos((BASE_LAT * Math.PI) / 180)),
      accuracyM: sigmaM * 1.5,
    };
  });
}

const cleanedDistance = (raw: RawTrackPoint[]) => summarizeTrack(cleanTrack(raw), { steps: 0, weightKg: 70 }).distanceM;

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
    // 28 m north at 1.4 m/s.
    ...northward(0, 28, 12_000, { speedMps: 1.4 }),
    // Paused point: must be dropped and trigger a new segment.
    { lat: BASE_LAT + 50 / 111_111, lng: BASE_LNG, timeMs: START_MS + 40_000, accuracyM: 5, paused: true },
    // Resumed further north, then another 28 m.
    ...northward(114, 28, 60_000, { speedMps: 1.4 }),
  ];

  const cleaned = cleanTrack(raw);
  assert.deepEqual([...new Set(cleaned.map((p) => p.segment))], [0, 1]);
  const gap = cleaned.findIndex((p) => p.segment === 1);
  assert.ok(cleaned[gap - 1].timeMs <= START_MS + 32_000 && cleaned[gap].timeMs === START_MS + 60_000);

  const summary = summarizeTrack(cleaned, { steps: 40, weightKg: 70 });
  // The two walks of 28 m, a few metres short at their ends, never the 86 m between them.
  assert.ok(Math.abs(summary.distanceM - 56) < 10, `expected ~56 m, got ${summary.distanceM}`);
  assert.ok(summary.elapsedMs >= 78_000 && summary.elapsedMs <= 80_000, `elapsed ${summary.elapsedMs}`);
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

test('walkStreak counts days that reached the target', () => {
  const daily = {
    '2026-06-12': 8500,
    '2026-06-13': 9200,
    '2026-06-14': 10100,
    '2026-06-15': 4000, // today not finished yet -> streak still 3
  };
  assert.equal(walkStreak(daily, 8000, '2026-06-15'), 3);
  assert.equal(walkStreak({ ...daily, '2026-06-15': 8100 }, 8000, '2026-06-15'), 4);
});

test('walk sync queue folds renames, drops unsent deletes, keeps tombstones, and ignores external walks', async () => {
  let stored: string | null = null;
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
  const walkById = new Map<string, WalkRecord>([['w-1', appWalk]]);
  const queue = createWalkQueue({
    read: async () => stored,
    write: async (v) => { stored = v; },
    loadWalk: async (id) => {
      const w = walkById.get(id);
      return w ? serializeWalk(w) : null;
    },
  });
  await queue.attach('user-1');

  const hcWalk: WalkRecord = { ...appWalk, id: 'hc:ext', source: 'health_connect', sourceApp: 'com.strava' };

  await queue.enqueueUpsert(hcWalk);
  assert.equal(queue.pendingCount(), 0);

  await queue.enqueueUpsert(appWalk);
  const renamedWalk: WalkRecord = { ...appWalk, title: 'Park loop', updatedAt: START_MS + 700_000 };
  await queue.enqueueUpsert(renamedWalk);
  assert.equal(queue.pendingCount(), 1);
  assert.equal(queue.entries()[0].op.kind, 'walk.upsert');
  // Queue entries store IDs only, never a second copy of the walk/route.
  assert.equal('walk' in queue.entries()[0].op, false);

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
  assert.equal(formatWalkSteps(2576, 1770), '2,576');
  assert.equal(formatWalkSteps(0, 5280), '~7,140');
  assert.equal(formatWalkSteps(0, 40), '0');
  assert.match(formatTime12h(new Date(2026, 5, 15, 14, 5).getTime()), /^2:05 PM$/);
  assert.match(formatTime12h(new Date(2026, 5, 15, 0, 9).getTime()), /^12:09 AM$/);
  assert.equal(defaultWalkTitle(new Date(2026, 5, 15, 8, 0).getTime()), 'Morning walk');
});

// ---- Regression tests for A2-A4, B5, C1-C5, D3 ----

function makeMemoryBackend(overrides?: Partial<WalkStoreBackend>) {
  const indexes = new Map<string, string>();
  const queues = new Map<string, string>();
  const routes = new Map<string, string>();
  const backend: WalkStoreBackend = {
    readIndex: async (scope) => indexes.get(scope) ?? null,
    writeIndex: async (scope, value) => { indexes.set(scope, value); },
    readQueue: async (scope) => queues.get(scope) ?? null,
    writeQueue: async (scope, value) => { queues.set(scope, value); },
    writeRoute: async (scope, id, encoded) => { routes.set(`${scope}:${id}`, encoded); },
    readRoute: async (scope, id) => routes.get(`${scope}:${id}`) ?? null,
    deleteRoute: async (scope, id) => { routes.delete(`${scope}:${id}`); },
    ...overrides,
  };
  return { backend, indexes, queues, routes };
}

function makeWalkRecord(id: string, routeEncoded: string | null, overrides?: Partial<WalkRecord>): WalkRecord {
  return {
    version: WALK_FORMAT_VERSION,
    id,
    title: 'Morning walk',
    startedAt: START_MS,
    endedAt: START_MS + 3_600_000,
    dateKey: '2026-06-15',
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: 5000,
    movingMs: 3_600_000,
    elapsedMs: 3_600_000,
    avgPaceSecPerKm: 720,
    elevationGainM: 20,
    elevationLossM: 18,
    steps: 6400,
    caloriesKcal: 210,
    weightKg: 70,
    routeEncoded,
    updatedAt: START_MS + 3_600_000,
    deletedAt: null,
    ...overrides,
  };
}

test('A2: saveFinishedWalk throws without scope and propagates storage write errors', async () => {
  const { backend } = makeMemoryBackend();
  const store = createWalkStore(backend);

  // Without scope -> must throw, never return silently.
  await assert.rejects(
    () => store.saveFinishedWalk(makeWalkRecord('w-no-scope', null)),
    /No active account scope/,
  );

  // Storage write failure -> must throw and not leave walk in memory.
  const failing = makeMemoryBackend({
    writeIndex: async () => { throw new Error('disk full'); },
  });
  const failStore = createWalkStore(failing.backend);
  await failStore.attach('user-a');
  await assert.rejects(
    () => failStore.saveFinishedWalk(makeWalkRecord('w-fail', null)),
    /disk full/,
  );
  assert.equal(failStore.getSnapshot().walks.length, 0);
});

test('A3: writes wait for attach load and corrupt stored data is never overwritten with empty', async () => {
  const existing = makeWalkRecord('w-existing', null);
  let releaseRead!: () => void;
  const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });

  const mem = makeMemoryBackend();
  mem.indexes.set('user-1', JSON.stringify({ walks: [existing], settings: { dailyStepTarget: 9000 } }));

  const delayedStore = createWalkStore({
    ...mem.backend,
    readIndex: async (scope) => {
      await readGate;
      return mem.indexes.get(scope) ?? null;
    },
  });

  // Kick off attach, then immediately save a new walk and update settings before read finishes.
  const pAttach = delayedStore.attach('user-1');
  const pSave = delayedStore.saveFinishedWalk(makeWalkRecord('w-new', null));
  const pSettings = delayedStore.updateSettings({ autoPauseEnabled: false });
  releaseRead();
  await Promise.all([pAttach, pSave, pSettings]);

  const snap = delayedStore.getSnapshot();
  assert.equal(snap.walks.length, 2);
  assert.ok(snap.walks.some((w) => w.id === 'w-existing'));
  assert.ok(snap.walks.some((w) => w.id === 'w-new'));
  assert.equal(snap.settings.dailyStepTarget, 9000);
  assert.equal(snap.settings.autoPauseEnabled, false);

  // Corrupt stored value must NEVER be overwritten with empty.
  const corruptMem = makeMemoryBackend();
  corruptMem.indexes.set('user-corrupt', '{not valid json!!!');
  const corruptStore = createWalkStore(corruptMem.backend);
  await corruptStore.attach('user-corrupt');
  assert.equal(corruptStore.getSnapshot().storageCorrupt, true);
  await assert.rejects(
    () => corruptStore.updateSettings({ dailyStepTarget: 10_000 }),
    /unreadable/,
  );
  await assert.rejects(
    () => corruptStore.saveFinishedWalk(makeWalkRecord('w-c', null)),
    /unreadable/,
  );
  assert.equal(corruptMem.indexes.get('user-corrupt'), '{not valid json!!!');
});

test('A4: per-walk route files, ID-only queue, tombstone route deletion, and 300 one-hour walks stay small', async () => {
  const mem = makeMemoryBackend();
  const store = createWalkStore(mem.backend);
  await store.attach('user-300');

  const oneHourPts = makeStraightTrack(3600, { climbM: 35 });
  const encoded1h = encodeRoute(oneHourPts);
  const summary1h = summarizeTrack(oneHourPts, { steps: 6500, weightKg: 70 });
  const preview1h = buildPreviewRoute(oneHourPts, MAX_PREVIEW_POINTS);
  const fastKm = fastestKmPace(summary1h.splits, summary1h.distanceM, summary1h.avgPaceSecPerKm);

  assert.ok(preview1h !== null);
  assert.ok(decodeRoute(preview1h!).length <= MAX_PREVIEW_POINTS);

  for (let i = 0; i < 300; i++) {
    const id = `walk-1h-${i}`;
    await store.saveFinishedWalk(
      makeWalkRecord(id, encoded1h, {
        startedAt: START_MS + i * 86_400_000,
        endedAt: START_MS + i * 86_400_000 + 3_600_000,
        distanceM: summary1h.distanceM + i,
        movingMs: summary1h.movingMs,
        avgPaceSecPerKm: summary1h.avgPaceSecPerKm,
        previewRoute: preview1h,
        fastestKmSec: fastKm,
      }),
    );
  }

  assert.equal(mem.routes.size, 300);
  const indexJson = mem.indexes.get('user-300') ?? '';
  const queueJson = mem.queues.get('user-300') ?? '';
  // Index for 300 1-hour walks must stay well under Android's 2 MB CursorWindow limit.
  assert.ok(indexJson.length < 500_000, `index too large: ${indexJson.length} bytes`);
  assert.ok(queueJson.length < 100_000, `queue too large: ${queueJson.length} bytes`);

  // Index entries must not embed full routes.
  const snap = store.getSnapshot();
  assert.equal(snap.walks.length, 300);
  assert.equal(snap.walks[0].routeEncoded, null);
  assert.equal(snap.walks[0].hasRoute, true);
  assert.ok(snap.walks[0].previewRoute !== null);

  // Best efforts come from the index without decoding full routes.
  const [count, longest, fastest] = groundFacts(snap.walks, 'all', '2030-01-01');
  assert.equal(count.value, '300');
  assert.equal(longest.value, ((summary1h.distanceM + 299) / 1000).toFixed(1));
  assert.equal(fastest.value, paceClock(fastKm));

  // Draining queue loads full route from disk on demand.
  const sentRoutes: Array<string | null> = [];
  await store.getQueue().drain({
    upsertWalk: async (w) => { sentRoutes.push(w.route); },
    deleteWalk: async () => {},
  });
  assert.equal(sentRoutes.length, 300);
  assert.equal(sentRoutes[0], encoded1h);

  // Deleting a walk deletes its route file at once and leaves no route on the tombstone.
  await store.deleteWalk('walk-1h-0');
  assert.equal(mem.routes.has('user-300:walk-1h-0'), false);
  const deleted = store.getSnapshot().walks.find((w) => w.id === 'walk-1h-0');
  assert.ok(deleted && deleted.deletedAt !== null);
  assert.equal(deleted.routeEncoded, null);
  assert.equal(deleted.previewRoute, null);
  assert.equal(deleted.hasRoute, false);
});

test('B5: cleanTrack goes on in a straight line that counts after a > 2 minute gap', () => {
  const raw: RawTrackPoint[] = [
    { lat: BASE_LAT, lng: BASE_LNG, timeMs: START_MS, accuracyM: 6 },
    { lat: BASE_LAT + 20 / 111_111, lng: BASE_LNG, timeMs: START_MS + 15_000, accuracyM: 6 },
    // No GPS for 130 seconds and 500 m (tunnel, sleeping phone).
    { lat: BASE_LAT + 520 / 111_111, lng: BASE_LNG, timeMs: START_MS + 145_000, accuracyM: 6 },
    { lat: BASE_LAT + 540 / 111_111, lng: BASE_LNG, timeMs: START_MS + 160_000, accuracyM: 6 },
  ];
  const cleaned = cleanTrack(raw);
  assert.equal(cleaned.length, 4);
  assert.ok(cleaned.every((p) => p.segment === 0));

  const summary = summarizeTrack(cleaned, { steps: 60, weightKg: 70 });
  assert.ok(Math.abs(summary.distanceM - 540) < 3, `expected ~540 m, got ${summary.distanceM}`);
  assert.equal(summary.movingMs, 160_000);

  // Ten minutes in a café, with a fix a few metres off, is a stop.
  const cafe = [...northward(0, 100, 0), ...northward(105, 100, 700_000)];
  const stop = summarizeTrack(cleanTrack(cafe), { steps: 0, weightKg: null });
  assert.ok(Math.abs(stop.distanceM - 205) < 12, `${stop.distanceM} m`);
  assert.ok(stop.movingMs < 190_000, `${stop.movingMs} ms`);
});

test('C1: computeWalkMetrics uses cleaned track distance, service moving time, and consistent pace/calories', () => {
  const track = makeStraightTrack(715); // ~1000 m
  const metrics = computeWalkMetrics({
    cleanedPoints: track,
    serviceDistanceM: 1800, // inflated native distance must NOT win over cleaned track
    serviceMovingMs: 700_000, // 700 s from service
    steps: 1300,
    weightKg: 70,
    startedAt: START_MS,
    endedAt: START_MS + 750_000,
  });
  assert.ok(Math.abs(metrics.distanceM - 1000) < 5, `expected ~1000 m, got ${metrics.distanceM}`);
  assert.equal(metrics.movingMs, 700_000);
  // Pace must match movingMs / distanceM = 700 s/km, not JS-only moving time.
  assert.ok(metrics.avgPaceSecPerKm !== null && Math.abs(metrics.avgPaceSecPerKm - 700) < 5);
  const expectedKcal = estimateWalkCalories({
    distanceM: metrics.distanceM,
    movingMs: metrics.movingMs,
    elevationGainM: metrics.elevationGainM,
    weightKg: 70,
  });
  assert.equal(metrics.caloriesKcal, expectedKcal);
});

test('C2: missing Health Connect day is unknown, sensor is not hidden, and unknown goals stay unanswered', () => {
  // HC connected but no row for today (null) + sensor has 5,200 steps -> sensor wins!
  const withSensor = mergeDaySteps({
    dateKey: '2026-06-15',
    healthConnectSteps: null,
    healthConnectDistanceM: null,
    sensorSteps: 5200,
    appWalks: [],
  });
  assert.equal(withSensor?.steps, 5200);
  assert.equal(withSensor?.source, 'sensor');

  // Both HC and sensor exist -> take the larger!
  const both = mergeDaySteps({
    dateKey: '2026-06-15',
    healthConnectSteps: 4000,
    healthConnectDistanceM: 2900,
    sensorSteps: 6300,
    appWalks: [],
  });
  assert.equal(both?.steps, 6300);

  // Neither has a row for the day -> unknown (null), so closed auto-goal stays unanswered (null, NOT not_done).
  const facts = computeWalkGoalFacts({
    dateKeys: ['2026-06-15'],
    walks: [],
    dailyStepTarget: 8000,
    healthConnectReadGranted: true,
    activityRecognition: true,
    hcDays: [],
    sensorMap: {},
  });
  assert.equal(facts['2026-06-15'].steps, null);
  assert.equal(facts['2026-06-15'].walkKm, null);
  assert.equal(dayResult({ kind: 'steps' }, { walk: facts['2026-06-15'] }, true), null);
});

test('C3: splitStepsByWakingHours splits multi-day deltas by 7 AM - 11 PM and makes no first-day guess', () => {
  // First reading -> no guess.
  assert.deepEqual(
    splitStepsByWakingHours({ deltaSteps: 5000, prevTimeMs: null, nowTimeMs: new Date(2026, 5, 15, 15, 0).getTime() }),
    {},
  );

  // From June 13 15:00 (8 waking hrs left: 15-23) to June 15 15:00 (8 waking hrs on June 15: 7-15),
  // with full 16 waking hrs on June 14 -> ratios 8 : 16 : 8 = 1 : 2 : 1!
  const split = splitStepsByWakingHours({
    deltaSteps: 12_000,
    prevTimeMs: new Date(2026, 5, 13, 15, 0).getTime(),
    nowTimeMs: new Date(2026, 5, 15, 15, 0).getTime(),
  });
  assert.deepEqual(split, {
    '2026-06-13': 3000,
    '2026-06-14': 6000,
    '2026-06-15': 3000,
  });
});

test('C4: external walks without a route estimate calories from distance', () => {
  const feed = mergeWalkFeed({
    ownWalks: [],
    weightKg: 70,
    externalWalks: [
      {
        externalId: 'hc-no-route',
        title: 'Lunch walk',
        sourceApp: 'com.strava',
        startedAt: START_MS,
        endedAt: START_MS + 1_800_000,
        dateKey: '2026-06-15',
        distanceM: 2500,
        steps: 3200,
        route: [],
      },
    ],
  });
  assert.equal(feed.length, 1);
  // 2.5 km flat at 70 kg = 88 kcal (ACSM net walking equation).
  assert.equal(feed[0].caloriesKcal, 88);
});

test('C5: resolveWalkWeight falls back to per-account cached weight when offline', async () => {
  const mem = makeMemoryBackend();
  const store = createWalkStore(mem.backend);
  await store.attach('user-offline');
  await store.updateSettings({ lastKnownWeightKg: 74.5 });

  // Re-attach (simulating fresh offline launch) and verify cached weight is retained.
  const reloaded = createWalkStore(mem.backend);
  await reloaded.attach('user-offline');
  assert.equal(reloaded.getSnapshot().settings.lastKnownWeightKg, 74.5);
  assert.equal(resolveWalkWeight(null, reloaded.getSnapshot().settings.lastKnownWeightKg), 74.5);
  assert.equal(resolveWalkWeight(73.2, reloaded.getSnapshot().settings.lastKnownWeightKg), 73.2);
});

test('D3: enhanceDarkMapStyle boosts contrast of roads, water, parks and labels', () => {
  const patched = enhanceDarkMapStyle({
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#000000' } },
      { id: 'water', type: 'fill', 'source-layer': 'water', paint: { 'fill-color': '#050505' } },
      { id: 'park', type: 'fill', 'source-layer': 'park', paint: { 'fill-color': '#080808' } },
      { id: 'road_primary', type: 'line', 'source-layer': 'transportation', paint: { 'line-color': '#111111' } },
      { id: 'place_city', type: 'symbol', paint: { 'text-color': '#444444' } },
    ],
  });
  assert.equal(patched.layers[0].paint?.['background-color'], '#14171c');
  assert.equal(patched.layers[1].paint?.['fill-color'], '#1d3958');
  assert.equal(patched.layers[2].paint?.['fill-color'], '#1b3628');
  assert.equal(patched.layers[3].paint?.['line-color'], '#738299');
  assert.equal(patched.layers[4].paint?.['text-color'], '#f1f5f9');
});

/** The account backup as the server keeps it: newest edit wins, a deleted walk stays deleted. */
function makeBackupServer() {
  const rows = new Map<string, { walk: SerializedWalkV1 | null; revision: number }>();
  let revision = 0;
  const server = {
    upsertWalk: async (walk: SerializedWalkV1) => {
      const row = rows.get(walk.id);
      if (!row || (row.walk && row.walk.updatedAt < walk.updatedAt)) rows.set(walk.id, { walk, revision: ++revision });
    },
    deleteWalk: async (id: string) => {
      if (rows.get(id)?.walk) rows.set(id, { walk: null, revision: ++revision });
    },
    changes: async (after: number) => {
      const changed = [...rows].filter(([, r]) => r.revision > after).sort((a, b) => a[1].revision - b[1].revision);
      const page = changed.slice(0, 2);
      return {
        walks: page.flatMap(([, r]) => (r.walk ? [r.walk] : [])),
        deleted: page.flatMap(([id, r]) => (r.walk ? [] : [id])),
        after: page.at(-1)?.[1].revision ?? after,
        more: changed.length > page.length,
      };
    },
  };
  return { server, rows };
}

const shownTitles = (store: ReturnType<typeof createWalkStore>) =>
  store.getSnapshot().walks.filter((w) => w.deletedAt === null).map((w) => w.title).sort();

test('backup: a second phone gets walks with routes, renames and deletes', async () => {
  const { server, rows } = makeBackupServer();
  const route = encodeRoute(makeStraightTrack(120, {}));
  const one = makeMemoryBackend();
  const two = makeMemoryBackend();
  const phoneOne = createWalkStore(one.backend);
  const phoneTwo = createWalkStore(two.backend);
  await phoneOne.attach('user');
  await phoneTwo.attach('user');
  for (const id of ['a', 'b', 'c']) await phoneOne.saveFinishedWalk(makeWalkRecord(id, route, { title: id }));
  await phoneOne.sync(server);
  assert.equal(phoneOne.getQueue().pendingCount(), 0);

  await phoneTwo.sync(server);
  assert.deepEqual(shownTitles(phoneTwo), ['a', 'b', 'c']);
  assert.equal(await phoneTwo.readWalkRoute('b'), route);
  assert.ok(phoneTwo.getSnapshot().walks.every((w) => w.previewRoute && w.routeEncoded === null));

  await phoneTwo.renameWalk('b', 'Park');
  await phoneTwo.deleteWalk('c');
  await phoneTwo.sync(server);
  assert.equal(rows.get('c')?.walk, null);
  await phoneOne.sync(server);
  assert.deepEqual(shownTitles(phoneOne), ['Park', 'a']);
  assert.equal(one.routes.has('user:c'), false);

  // Neither phone has anything left to say, also after a restart.
  const again = createWalkStore(one.backend);
  await again.attach('user');
  let calls = 0;
  await again.sync({ ...server, upsertWalk: async () => { calls++; }, deleteWalk: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.deepEqual(shownTitles(again), ['Park', 'a']);
});

test('backup: a rename or delete made while the walk is being sent still goes out', async () => {
  const { server, rows } = makeBackupServer();
  const store = createWalkStore(makeMemoryBackend().backend);
  await store.attach('user');
  await store.saveFinishedWalk(makeWalkRecord('a', null));
  await store.saveFinishedWalk(makeWalkRecord('b', null));
  await store.saveFinishedWalk(makeWalkRecord('c', null));
  let first = true;
  await store.sync({
    ...server,
    upsertWalk: async (walk) => {
      await server.upsertWalk(walk);
      if (!first) return;
      first = false;
      await store.renameWalk('a', 'Renamed');
      await store.deleteWalk('b');
    },
  });
  assert.equal(rows.get('a')?.walk?.title, 'Renamed');
  assert.equal(rows.get('b')?.walk ?? null, null);
  assert.ok(rows.get('c')?.walk);
  assert.equal(store.getQueue().pendingCount(), 0);
});

test('backup: a lost answer, a refused walk and a stop before queueing lose nothing', async () => {
  const { server, rows } = makeBackupServer();
  const mem = makeMemoryBackend();
  const store = createWalkStore(mem.backend);
  await store.attach('user');
  await store.saveFinishedWalk(makeWalkRecord('a', null));
  // The server saved it, but the answer never came. Deleting it here must reach the server.
  await assert.doesNotReject(store.getQueue().drain({
    ...server,
    upsertWalk: async (walk) => { await server.upsertWalk(walk); throw new Error('offline'); },
  }));
  await store.deleteWalk('a');
  await store.sync(server);
  assert.equal(rows.get('a')?.walk, null);

  await store.saveFinishedWalk(makeWalkRecord('full', null));
  await store.saveFinishedWalk(makeWalkRecord('ok', null));
  await store.sync({
    ...server,
    upsertWalk: async (walk) => {
      if (walk.id === 'full') throw new WalkRefused('Walk backup is full');
      await server.upsertWalk(walk);
    },
  });
  assert.ok(rows.get('ok')?.walk);
  assert.deepEqual(store.getQueue().entries().map((e) => e.op.id), ['full']);

  // The app stopped after the walk was saved and before it was queued.
  mem.queues.clear();
  const restarted = createWalkStore(mem.backend);
  await restarted.attach('user');
  assert.equal(restarted.getQueue().pendingCount(), 0);
  await restarted.sync(server);
  assert.ok(rows.get('full')?.walk);
});

test('a walk found the next morning ends when the walking did', () => {
  const startedAt = START_MS;
  const morning = startedAt + 16 * 3_600_000;
  const points = [{ timeMs: startedAt + 1_000 }, { timeMs: startedAt + 1_200_000 }];
  assert.equal(walkEnd({ startedAt, movingMs: 1_100_000, points }, morning), startedAt + 1_200_000);
  // Without GPS the moving time is all there is.
  assert.equal(walkEnd({ startedAt, movingMs: 900_000, points: [] }, morning), startedAt + 900_000);
  assert.equal(walkEnd({ startedAt, movingMs: 900_000, points: [] }, startedAt + 60_000), startedAt + 60_000);
});

test('long walk (3 hours, 11,000 points) stays well within /api/walks 400k route limit and 60-point preview', () => {
  const pts = makeStraightTrack(11_000, { pauseAt: 5_500, pauseLen: 180, climbM: 120 });
  const encoded = encodeRoute(pts);
  const preview = buildPreviewRoute(pts, MAX_PREVIEW_POINTS);
  assert.ok(encoded.length < 400_000, `3h route too large for /api/walks: ${encoded.length} chars`);
  assert.ok(encoded.length < 100_000, `3h route unexpectedly large: ${encoded.length} chars`);
  assert.ok(preview !== null && decodeRoute(preview).length <= MAX_PREVIEW_POINTS);
  const summary = summarizeTrack(decodeRoute(encoded), { steps: 19_000, weightKg: 70 });
  assert.ok(summary.distanceM > 15_000 && summary.distanceM < 16_000);
  assert.equal(summary.splits.length, 16);
});

test('bad GPS: 10 minutes standing still with 10-30 m noise adds almost no distance, and a 2 km spike adds none', () => {
  // Deterministic 10-minute (300 samples @ 2 s) stationary noise cloud of 10-24 m around BASE_LAT/BASE_LNG.
  const noisyStill: RawTrackPoint[] = [];
  for (let i = 0; i < 300; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2); // golden-angle scatter
    const radiusM = 10 + (i % 15); // 10..24 m noise
    const dLat = (Math.cos(angle) * radiusM) / 111_111;
    const dLng = (Math.sin(angle) * radiusM) / (111_111 * Math.cos((BASE_LAT * Math.PI) / 180));
    noisyStill.push({
      lat: BASE_LAT + dLat,
      lng: BASE_LNG + dLng,
      timeMs: START_MS + i * 2000,
      accuracyM: 20 + (i % 11), // 20..30 m accuracy
      speedMps: i % 3 === 0 ? 0 : null,
    });
  }
  const stillClean = cleanTrack(noisyStill);
  const stillSummary = summarizeTrack(stillClean, { steps: 0, weightKg: 70 });
  assert.ok(stillSummary.distanceM < 30, `stationary 10-30 m GPS noise added ${stillSummary.distanceM} m`);

  // Normal walk with a single 2 km teleport spike in the middle -> spike must add 0 m.
  const walkWithSpike: RawTrackPoint[] = [
    { lat: BASE_LAT, lng: BASE_LNG, timeMs: START_MS, accuracyM: 6, speedMps: 1.4 },
    { lat: BASE_LAT + 14 / 111_111, lng: BASE_LNG, timeMs: START_MS + 10_000, accuracyM: 6, speedMps: 1.4 },
    // 2 km spike 1 second later
    { lat: BASE_LAT + 2014 / 111_111, lng: BASE_LNG, timeMs: START_MS + 11_000, accuracyM: 12, speedMps: 1.4 },
    { lat: BASE_LAT + 28 / 111_111, lng: BASE_LNG, timeMs: START_MS + 20_000, accuracyM: 6, speedMps: 1.4 },
  ];
  const spikeSummary = summarizeTrack(cleanTrack(walkWithSpike), { steps: 40, weightKg: 70 });
  assert.ok(Math.abs(spikeSummary.distanceM - 28) < 2, `2 km spike affected distance: ${spikeSummary.distanceM} m`);
});

test('midnight crossing attributes walk to start day and splits overnight steps across both days', () => {
  const startLate = new Date(2026, 5, 15, 23, 50, 0).getTime();
  const endEarly = new Date(2026, 5, 16, 0, 15, 0).getTime();
  const dateKey = formatDateKey(new Date(startLate));
  assert.equal(dateKey, '2026-06-15');

  // Step counter delta from 22:00 Day 1 (1 waking hr left) to 08:00 Day 2 (1 waking hr elapsed) -> 50/50 split.
  const split = splitStepsByWakingHours({
    deltaSteps: 2000,
    prevTimeMs: new Date(2026, 5, 15, 22, 0, 0).getTime(),
    nowTimeMs: new Date(2026, 5, 16, 8, 0, 0).getTime(),
  });
  assert.deepEqual(split, { '2026-06-15': 1000, '2026-06-16': 1000 });

  // Goal facts keep Day 1's walk on Day 1 and evaluate Day 2 independently.
  const midnightWalk = makeWalkRecord('w-mid', null, {
    startedAt: startLate,
    endedAt: endEarly,
    dateKey,
    distanceM: 2000,
    movingMs: 1_500_000,
    steps: 2600,
  });
  const facts = computeWalkGoalFacts({
    dateKeys: ['2026-06-15', '2026-06-16'],
    walks: [midnightWalk],
    dailyStepTarget: 8000,
    healthConnectReadGranted: false,
    activityRecognition: true,
    hcDays: [],
    sensorMap: split,
  });
  assert.equal(facts['2026-06-15'].steps, 2600);
  assert.equal(facts['2026-06-15'].walkKm, 2);
  assert.equal(facts['2026-06-16'].steps, 1000);
  assert.equal(facts['2026-06-16'].walkKm, null);
});

test('weak GPS: a 1 km walk stays within 10% at every accuracy, with and without a reported speed', () => {
  for (const sigmaM of [3, 8, 13, 18]) {
    for (const speedMps of [1.4, null]) {
      const measured = [1, 2, 3, 4].map((seed) => cleanedDistance(wander(northward(0, 1000, 0, { speedMps }), sigmaM, seed * 7919)));
      const mean = measured.reduce((a, b) => a + b, 0) / measured.length;
      assert.ok(Math.abs(mean - 1000) < 100, `error of ${sigmaM} m, speed ${speedMps}: ${measured.join(', ')} m`);
    }
  }
});

test('weak GPS: ten minutes standing still adds nothing when the phone reports no speed', () => {
  const still = Array.from({ length: 600 }, (_, i) => ({ lat: BASE_LAT, lng: BASE_LNG, timeMs: START_MS + i * 1000, speedMps: 0.05 }));
  for (const sigmaM of [3, 8, 18]) assert.equal(cleanedDistance(wander(still, sigmaM, 7919)), 0);
});

test('a walk around a block keeps its corners', () => {
  const side = 140;
  const block: RawTrackPoint[] = Array.from({ length: 401 }, (_, i) => {
    const along = i * 1.4;
    const [north, east] = [
      [along, 0],
      [side, along - side],
      [3 * side - along, side],
      [0, 4 * side - along],
    ][Math.min(3, Math.floor(along / side))];
    return {
      lat: BASE_LAT + north / 111_195,
      lng: BASE_LNG + east / (111_195 * Math.cos((BASE_LAT * Math.PI) / 180)),
      timeMs: START_MS + i * 1000,
      accuracyM: 6,
      speedMps: 1.4,
    };
  });
  const distance = cleanedDistance(block);
  assert.ok(distance > 560 * 0.95 && distance < 560 * 1.02, `expected ~560 m, got ${distance}`);
});

test('the live track agrees with the saved one on a long walk with a pause, and starts over for another walk', () => {
  const first = wander(northward(0, 2800, 0), 5, 7919);
  const second = wander(northward(3000, 2800, 2_100_000), 5, 104_729);
  const raw = [...first, { ...first[first.length - 1], timeMs: START_MS + 2_050_000, paused: true }, ...second];
  const live = createLiveTrack();
  let shown: CleanPoint[] = [];
  for (let n = 0; n <= raw.length; n += 25) shown = live(raw.slice(0, n));
  shown = live(raw);

  const saved = cleanTrack(raw);
  const metres = (track: CleanPoint[]) => summarizeTrack(track, { steps: 0, weightKg: null }).distanceM;
  assert.ok(Math.abs(metres(shown) - metres(saved)) < 15, `live ${metres(shown)}, saved ${metres(saved)}`);
  assert.deepEqual([...new Set(shown.map((p) => p.segment))], [0, 1]);
  assert.ok(shown.every((p, i) => i === 0 || p.timeMs > shown[i - 1].timeMs));

  const other = northward(0, 100, 9_000_000);
  assert.deepEqual(live(other), cleanTrack(other));
  assert.deepEqual(live([]), []);
});

test('a phone that always reports a speed of 0 still gets its walks measured, short ones too', () => {
  const short = cleanedDistance(northward(0, 60, 0, { speedMps: 0 }));
  assert.ok(Math.abs(short - 60) < 10, `expected ~60 m, got ${short}`);
  for (const sigmaM of [3, 8]) {
    const long = cleanedDistance(wander(northward(0, 1000, 0, { speedMps: 0 }), sigmaM, 7919));
    assert.ok(Math.abs(long - 1000) < 100, `error of ${sigmaM} m: ${long} m`);
  }
  // The emulator's walk: 10 fixes 7.2 m apart.
  const fast = Array.from({ length: 10 }, (_, i) => ({ lat: BASE_LAT + i * 0.000065, lng: BASE_LNG, timeMs: START_MS + i * 1100, accuracyM: 5, speedMps: 0 }));
  assert.ok(Math.abs(cleanedDistance(fast) - 65) < 10, `expected ~65 m, got ${cleanedDistance(fast)}`);
});

test('very long walks (4h = 9,600 fixes and 10h = 24,000 fixes): JS speed, upload size, and live vs saved distance', () => {
  for (const hours of [4, 10]) {
    const count = hours * 2400; // 1.5 s cadence
    const raw: RawTrackPoint[] = Array.from({ length: count }, (_, i) => ({
      lat: BASE_LAT + (i * 2.1) / 111_195,
      lng: BASE_LNG + Math.sin(i / 40) * 0.0001,
      timeMs: START_MS + i * 1500,
      altitudeM: 25 + (i % 100) * 0.1,
      accuracyM: 6,
      speedMps: 1.4,
    }));

    const live = createLiveTrack();
    const tLive0 = performance.now();
    let livePts: CleanPoint[] = [];
    let liveCalls = 0;
    for (let n = 200; n <= count; n += 200) {
      livePts = live(raw.slice(0, n));
      liveCalls++;
    }
    const liveMsPerCall = (performance.now() - tLive0) / liveCalls;

    const tSave0 = performance.now();
    const saved = cleanTrack(raw);
    const encoded = encodeRoute(saved);
    const saveMs = performance.now() - tSave0;

    const tDetail0 = performance.now();
    const decoded = decodeRoute(encoded);
    const summary = summarizeTrack(decoded, { steps: hours * 6000, weightKg: 70 });
    const detailMs = performance.now() - tDetail0;

    const liveDist = summarizeTrack(livePts, { steps: 0, weightKg: null }).distanceM;
    const relErr = Math.abs(liveDist - summary.distanceM) / summary.distanceM;
    const heapMb = (process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1);

    console.log(
      `JS ${hours}h (${count} fixes): live=${liveDist.toFixed(1)}m, saved=${summary.distanceM.toFixed(1)}m, ` +
        `diff=${(relErr * 100).toFixed(4)}%, liveAvg=${liveMsPerCall.toFixed(2)}ms/call, ` +
        `save=${saveMs.toFixed(1)}ms, detail=${detailMs.toFixed(1)}ms, encoded=${encoded.length} chars (limit 400000), heap=${heapMb}MB`,
    );

    assert.ok(relErr <= 0.005, `${hours}h live vs saved mismatch: ${liveDist} vs ${summary.distanceM}`);
    assert.ok(encoded.length < 400_000, `${hours}h encoded route exceeds 400k API limit: ${encoded.length}`);
  }
});

test('live calories on a hilly 4h walk agree with saved calories with bounded O(1) elevation tracking', () => {
  const count = 9_600; // 4 hours @ 1.5 s
  const raw: RawTrackPoint[] = Array.from({ length: count }, (_, i) => ({
    lat: BASE_LAT + (i * 2.1) / 111_195,
    lng: BASE_LNG,
    timeMs: START_MS + i * 1500,
    // Steady climb + rolling hills (~600 m total climb)
    altitudeM: 50 + (i / count) * 450 + Math.sin(i / 180) * 30,
    accuracyM: 6,
    speedMps: 1.4,
  }));

  const live = createLiveTrack();
  const liveGain = createLiveElevationGain();
  let liveCleaned: CleanPoint[] = [];
  let gainM = 0;
  for (let n = 200; n <= count; n += 200) {
    liveCleaned = live(raw.slice(0, n));
    gainM = liveGain(liveCleaned);
  }
  const savedCleaned = cleanTrack(raw);
  const savedElev = computeElevation(savedCleaned);
  const movingMs = count * 1500;
  const savedMetrics = computeWalkMetrics({
    cleanedPoints: savedCleaned,
    serviceDistanceM: 0,
    serviceMovingMs: movingMs,
    steps: 24_000,
    weightKg: 72,
    startedAt: START_MS,
    endedAt: START_MS + movingMs,
  });
  const liveMetrics = computeWalkMetrics({
    cleanedPoints: [],
    serviceDistanceM: savedMetrics.distanceM,
    serviceMovingMs: movingMs,
    elevationGainM: gainM,
    steps: 24_000,
    weightKg: 72,
    startedAt: START_MS,
    endedAt: START_MS + movingMs,
  });

  assert.ok(gainM > 400, `expected significant climb, got ${gainM} m`);
  assert.ok(Math.abs(gainM - savedElev.gainM) < 2, `live gain ${gainM} m != saved gain ${savedElev.gainM} m`);
  assert.ok(
    liveMetrics.caloriesKcal !== null && savedMetrics.caloriesKcal !== null && Math.abs(liveMetrics.caloriesKcal - savedMetrics.caloriesKcal) <= 1,
    `live calories ${liveMetrics.caloriesKcal} != saved calories ${savedMetrics.caloriesKcal}`,
  );
});

test('start readiness: rejects stale or inaccurate fixes, accepts fresh <=35 m fix, offers Start without GPS after 15 s', () => {
  const openedAt = 1_750_000_100_000;
  // Stale cached fix from 2 minutes before screen opened -> rejected
  assert.equal(
    isUsableReadyFix({ lat: BASE_LAT, lng: BASE_LNG, accuracyM: 6, timestampMs: openedAt - 120_000 }, openedAt, openedAt + 1_000),
    false,
  );
  // Poor accuracy (> 35 m) -> rejected
  assert.equal(
    isUsableReadyFix({ lat: BASE_LAT, lng: BASE_LNG, accuracyM: 42, timestampMs: openedAt + 1_000 }, openedAt, openedAt + 1_000),
    false,
  );
  // Missing accuracy or timestamp -> rejected
  assert.equal(
    isUsableReadyFix({ lat: BASE_LAT, lng: BASE_LNG, accuracyM: null, timestampMs: openedAt + 1_000 }, openedAt, openedAt + 1_000),
    false,
  );
  // Fresh usable fix (<= 35 m) -> accepted
  assert.equal(
    isUsableReadyFix({ lat: BASE_LAT, lng: BASE_LNG, accuracyM: 12, timestampMs: openedAt + 2_000 }, openedAt, openedAt + 2_500),
    true,
  );
  // Start without GPS offered only after 15 s when no ready fix arrived
  assert.equal(shouldOfferStartWithoutGps(openedAt, openedAt + 14_999, false), false);
  assert.equal(shouldOfferStartWithoutGps(openedAt, openedAt + READY_OFFER_NO_GPS_MS, false), true);
  assert.equal(shouldOfferStartWithoutGps(openedAt, openedAt + READY_OFFER_NO_GPS_MS, true), false);
});

test('offline maps math: tile count, 3000-tile & 50 MB limits, TileJSON maxzoom, fallback style, and showMapOnRecord default', async () => {
  // Small neighborhood (~1 km x 1 km in Central Park) at z0..14 should be tiny and allowed.
  const smallBounds = { north: 40.786, south: 40.776, east: -73.961, west: -73.972 };
  const smallTiles = countTilesForBounds(smallBounds, 0, OPENFREEMAP_DEFAULT_MAX_ZOOM);
  assert.ok(smallTiles >= 15 && smallTiles <= 80, `unexpected small tile count: ${smallTiles}`);
  const smallCheck = validateOfflineSelection(smallBounds, 0, OPENFREEMAP_DEFAULT_MAX_ZOOM);
  assert.equal(smallCheck.ok, true);
  assert.equal(smallCheck.tileCount, smallTiles);
  assert.equal(smallCheck.estimatedBytes, estimateDownloadBytes(smallTiles));

  // Measured on a phone: 28 tiles of a dense city took 22 MB with fonts. The estimate must not promise less.
  assert.ok(estimateDownloadBytes(28) >= 21 * 1024 * 1024 && estimateDownloadBytes(28) <= 25 * 1024 * 1024);
  // A town of about 10 km x 10 km still fits.
  assert.equal(validateOfflineSelection({ north: 40.83, south: 40.74, east: -73.9, west: -74.02 }, 0, OPENFREEMAP_DEFAULT_MAX_ZOOM).ok, true);

  // Huge region (~2 deg x 2 deg) at z0..14 exceeds the 3,000-tile / 50 MB OpenFreeMap cap.
  const hugeBounds = { north: 41.8, south: 39.8, east: -73.0, west: -75.0 };
  const hugeCheck = validateOfflineSelection(hugeBounds, 0, OPENFREEMAP_DEFAULT_MAX_ZOOM);
  assert.equal(hugeCheck.ok, false);
  assert.ok(hugeCheck.tileCount > OPENFREEMAP_MAX_TILES || hugeCheck.estimatedBytes > OPENFREEMAP_MAX_BYTES);
  assert.equal(hugeCheck.reason, 'Zoom in to save a smaller area');

  // TileJSON maxzoom parsing clamps to sensible bounds (<= 14) and falls back to 14.
  assert.equal(parseTileJsonMaxZoom({ maxzoom: 14 }), 14);
  assert.equal(parseTileJsonMaxZoom({ maxzoom: 12 }), 12);
  assert.equal(parseTileJsonMaxZoom({ maxzoom: 22 }), 14);
  assert.equal(parseTileJsonMaxZoom({}), OPENFREEMAP_DEFAULT_MAX_ZOOM);
  assert.equal(parseTileJsonMaxZoom(null), OPENFREEMAP_DEFAULT_MAX_ZOOM);

  // Byte formatting stays concise.
  assert.equal(formatBytesShort(512 * 1024), '512 KB');
  assert.equal(formatBytesShort(2.5 * 1024 * 1024), '2.5 MB');
  assert.equal(formatBytesShort(12.4 * 1024 * 1024), '12 MB');

  // Fallback map style is valid MapLibre v8 JSON with no network sources, distinct light/dark backgrounds.
  const lightStyle = JSON.parse(buildFallbackMapStyle(false));
  const darkStyle = JSON.parse(buildFallbackMapStyle(true));
  assert.equal(lightStyle.version, 8);
  assert.deepEqual(lightStyle.sources, {});
  assert.equal(lightStyle.layers[0].type, 'background');
  assert.notEqual(lightStyle.layers[0].paint['background-color'], darkStyle.layers[0].paint['background-color']);

  // showMapOnRecord and shareHideEnds default to true and persist per account in storeCore.
  const mem = makeMemoryBackend();
  const store = createWalkStore(mem.backend);
  await store.attach('user-map-toggle');
  assert.equal(store.getSnapshot().settings.showMapOnRecord, true);
  assert.equal(store.getSnapshot().settings.shareHideEnds, true);
  await store.updateSettings({ showMapOnRecord: false, shareHideEnds: false });
  assert.equal(store.getSnapshot().settings.showMapOnRecord, false);
  assert.equal(store.getSnapshot().settings.shareHideEnds, false);

  // Weekly OpenFreeMap TileJSON version pinning: downloaded area stays pinned to version A
  // in both light & dark styles even when server advances to version B, until Update re-pins.
  const tileJsonV1 = {
    tiles: ['https://tiles.openfreemap.org/planet/20261220_080001_pt/{z}/{x}/{y}.pbf'],
    minzoom: 0,
    maxzoom: 14,
  };
  const tileJsonV2 = {
    tiles: ['https://tiles.openfreemap.org/planet/20261227_080001_pt/{z}/{x}/{y}.pbf'],
    minzoom: 0,
    maxzoom: 14,
  };
  const lightBase = {
    version: 8,
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'road-label', type: 'symbol', layout: { 'text-font': ['Noto Sans Regular'] } },
      { id: 'place-label', type: 'symbol', layout: { 'text-font': ['Noto Sans Bold'] } },
      { id: 'water-label', type: 'symbol', layout: { 'text-font': ['Noto Sans Italic'] } },
    ],
  };
  const darkBase = {
    version: 8,
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [{ id: 'road-label', type: 'symbol', layout: { 'text-font': ['Noto Sans Regular'] } }],
  };
  const pinnedLightV1 = pinTileJsonInStyle(lightBase, tileJsonV1);
  const pinnedDarkV1 = pinTileJsonInStyle(darkBase, tileJsonV1);
  const omtLightV1 = (pinnedLightV1.sources as Record<string, Record<string, unknown>>).openmaptiles;
  const omtDarkV1 = (pinnedDarkV1.sources as Record<string, Record<string, unknown>>).openmaptiles;
  assert.equal(omtLightV1.url, undefined);
  assert.deepEqual(omtLightV1.tiles, tileJsonV1.tiles);
  assert.deepEqual(omtDarkV1.tiles, tileJsonV1.tiles);
  // Pinning again, for a first area saved later, takes version B.
  const pinnedDarkV2 = pinTileJsonInStyle(darkBase, tileJsonV2);
  assert.deepEqual(
    (pinnedDarkV2.sources as Record<string, Record<string, unknown>>).openmaptiles.tiles,
    tileJsonV2.tiles,
  );
  // Dark style fonts & sprites are a strict subset of light style (no extra download needed).
  assert.equal(darkBase.sprite, lightBase.sprite);
  assert.equal(darkBase.glyphs, lightBase.glyphs);
  const lightFonts = new Set(collectStyleFontStacks(lightBase));
  for (const stack of collectStyleFontStacks(darkBase)) {
    assert.ok(lightFonts.has(stack), `dark font stack ${stack} missing from light style`);
  }
});

test('share route evaluation: loop, out-and-back, short (<400m), and 2-segment paused walk with cut on/off', () => {
  // 1) Closed loop (~1.8 km)
  const loopPts: CleanPoint[] = [];
  for (let i = 0; i <= 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    loopPts.push({
      lat: BASE_LAT + Math.sin(a) * 0.0026,
      lng: BASE_LNG + Math.cos(a) * 0.0034,
      timeMs: START_MS + i * 5_000,
      altitudeM: 25,
      segment: 0,
    });
  }
  const loopCut = evaluateShareRoute(loopPts, true, 200);
  const loopFull = evaluateShareRoute(loopPts, false, 200);
  assert.equal(loopCut.hiddenBecauseShort, false);
  assert.equal(loopCut.trimmed, true);
  assert.ok(loopCut.points.length > 20 && loopCut.points.length < loopPts.length);
  assert.equal(loopFull.points.length, loopPts.length);

  // 2) There-and-back (~1.6 km)
  const outBackPts: CleanPoint[] = [];
  for (let i = 0; i <= 160; i++) {
    const frac = i <= 80 ? i / 80 : (160 - i) / 80;
    outBackPts.push({
      lat: BASE_LAT + frac * 0.0072,
      lng: BASE_LNG,
      timeMs: START_MS + i * 5_000,
      altitudeM: 25,
      segment: 0,
    });
  }
  const outBackCut = evaluateShareRoute(outBackPts, true, 200);
  assert.equal(outBackCut.hiddenBecauseShort, false);
  assert.ok(outBackCut.points.length > 20);

  // 3) Short walk under 400 m (~320 m): cut ON hides route, cut OFF shows full route.
  const shortPts = makeStraightTrack(230); // ~322 m
  const shortCut = evaluateShareRoute(shortPts, true, 200);
  const shortFull = evaluateShareRoute(shortPts, false, 200);
  assert.equal(shortCut.hiddenBecauseShort, true);
  assert.equal(shortCut.points.length, 0);
  assert.equal(shortFull.hiddenBecauseShort, false);
  assert.equal(shortFull.points.length, shortPts.length);

  // 4) Paused walk with 2 segments (~1.5 km total): cut ON keeps both segments; short 2-segment (~600 m) hides (<50% left).
  const pausedLong = makeStraightTrack(1070, { pauseAt: 535, pauseLen: 120 });
  const pausedLongCut = evaluateShareRoute(pausedLong, true, 200);
  assert.equal(pausedLongCut.hiddenBecauseShort, false);
  assert.ok(new Set(pausedLongCut.points.map((p) => p.segment)).size === 2);

  const pausedShort = makeStraightTrack(430, { pauseAt: 215, pauseLen: 120 }); // ~600 m -> ~200 m left (< 50%)
  const pausedShortCut = evaluateShareRoute(pausedShort, true, 200);
  assert.equal(pausedShortCut.hiddenBecauseShort, true);
  assert.equal(pausedShortCut.points.length, 0);
});

test('only a start by mistake can be discarded', () => {
  assert.equal(hasWalked({ distanceM: 0, steps: 0 }), false);
  assert.equal(hasWalked({ distanceM: 12, steps: 15 }), false);
  assert.equal(hasWalked({ distanceM: 30, steps: 0 }), true);
  assert.equal(hasWalked({ distanceM: 0, steps: 40 }), true);
});
