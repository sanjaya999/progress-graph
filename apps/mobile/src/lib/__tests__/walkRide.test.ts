import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { deserializeWalk, serializeWalk } from '../walk/codec.ts';
import { bestEfforts, cleanTrack, computeWalkMetrics, formatWalkSteps } from '../walk/math.ts';
import { tileLayerIds } from '../walk/offlineMath.ts';
import { countedDuringWalk, isRide, realWalks } from '../walk/ride.ts';
import { mergeDaySteps, nonWalkSteps } from '../walk/steps.ts';
import { computeWalkGoalFacts, createWalkStore } from '../walk/storeCore.ts';
import type { WalkBackupServer, WalkStoreBackend } from '../walk/storeCore.ts';
import type { RawTrackPoint, WalkRecord } from '../walk/types.ts';

const START_MS = Date.UTC(2026, 5, 15, 12);

function walkOf(distanceM: number, kmh: number, steps: number, more: Partial<WalkRecord> = {}): WalkRecord {
  const movingMs = Math.round((distanceM / (kmh / 3.6)) * 1000);
  return {
    version: 1, id: 'w', title: 'Morning walk', startedAt: START_MS, endedAt: START_MS + movingMs, dateKey: '2026-06-15',
    source: 'app', sourceApp: null, externalId: null, distanceM, movingMs, elapsedMs: movingMs,
    avgPaceSecPerKm: Math.round(movingMs / distanceM), elevationGainM: 0, elevationLossM: 0,
    steps, stepsCounted: true, caloriesKcal: 200, weightKg: 70, routeEncoded: null, updatedAt: START_MS + movingMs, deletedAt: null, ...more,
  };
}

/** What a phone records at an even speed, once a second, in a public park. */
function track(seconds: number, kmh: number): RawTrackPoint[] {
  return Array.from({ length: seconds + 1 }, (_, s) => ({
    lat: 40.7812 + (s * (kmh / 3.6)) / 111_195, lng: -73.9665, timeMs: START_MS + s * 1000, accuracyM: 6,
  }));
}

describe('a ride', () => {
  for (const kmh of [10, 20, 30]) {
    test(`is a scooter at ${kmh} km/h, from its recorded points`, () => {
      const seconds = 15 * 60;
      const { distanceM, movingMs, steps } = computeWalkMetrics({
        cleanedPoints: cleanTrack(track(seconds, kmh)), serviceDistanceM: 0, serviceMovingMs: seconds * 1000,
        steps: 12, weightKg: 70, startedAt: START_MS, endedAt: START_MS + seconds * 1000,
      });
      assert.ok(Math.abs(distanceM - (seconds * kmh) / 3.6) < 150, `${distanceM} m`);
      assert.equal(isRide(walkOf(distanceM, kmh, steps, { movingMs })), true);
    });
  }

  test('also has some steps from bumps and from walking to the scooter', () => {
    assert.equal(isRide(walkOf(6_000, 20, 400)), true);
  });

  const honest: Array<[string, WalkRecord]> = [
    ['a walk', walkOf(5_000, 5, 6_700)],
    ['a tall person with long strides', walkOf(8_000, 6.5, 7_600)],
    ['a run', walkOf(10_000, 12, 9_000)],
    ['a sprinter over a whole kilometre', walkOf(1_000, 30, 410)],
    ['a run whose counter missed half', walkOf(10_000, 14, 4_000)],
    ['stairs, with far more steps than distance', walkOf(1_100, 2, 4_000)],
    ['a walk with the phone in a bag that counted little', walkOf(4_000, 5, 300)],
    ['a walk with the phone still on a pram', walkOf(4_000, 5, 0)],
    ['a run whose counter started two thirds in', walkOf(6_000, 11, 1_900)],
    ['a short ride', walkOf(900, 25, 0)],
    ['half a walk and half a ride', walkOf(4_000, 9, 2_700)],
  ];
  for (const [what, walk] of honest) test(`is not ${what}`, () => assert.equal(isRide(walk), false));

  test('needs a counter that is known to have run, and its owner has the last word', () => {
    assert.equal(isRide(walkOf(6_000, 20, 0)), true);
    assert.equal(isRide(walkOf(6_000, 20, 0, { stepsCounted: false })), false);
    assert.equal(isRide(walkOf(6_000, 20, 0, { stepsCounted: undefined })), false);
    assert.equal(isRide(walkOf(6_000, 20, 0, { confirmedWalk: true })), false);
    assert.equal(isRide(walkOf(6_000, 20, 0, { source: 'health_connect' })), false);
    assert.equal(isRide(walkOf(6_000, 20, 0, { movingMs: 0 })), false);
  });
});

describe('whether steps were counted', () => {
  test('is known only when the start and the end agree', () => {
    assert.equal(countedDuringWalk(true, true, 0), true);
    assert.equal(countedDuringWalk(true, true, 900), true);
    assert.equal(countedDuringWalk(false, false, 0), false);
    // Allowed or taken away halfway, a walk from before an update, or a phone that did not answer.
    for (const [start, end, steps] of [[false, true, 0], [false, true, 500], [true, false, 0], [null, true, 0], [true, null, 0], [false, false, 50]] as const) {
      assert.equal(countedDuringWalk(start, end, steps), undefined);
    }
  });

  test('decides between a counted 0 and an estimate', () => {
    assert.equal(formatWalkSteps(0, 5_280, true), '0');
    assert.equal(formatWalkSteps(0, 5_280, false), '~7,140');
    assert.equal(formatWalkSteps(0, 5_280), '~7,140');
    assert.equal(formatWalkSteps(2_576, 1_770, true), '2,576');
  });
});

describe('a ride does not count', () => {
  const ride = walkOf(9_000, 25, 40, { id: 'ride', fastestKmSec: 140 });
  const walk = walkOf(3_000, 5, 4_000, { id: 'walk', fastestKmSec: 700 });
  const facts = (walks: WalkRecord[]) => computeWalkGoalFacts({
    dateKeys: ['2026-06-15'], walks, dailyStepTarget: 8_000, healthConnectReadGranted: false, activityRecognition: true, hcDays: [], sensorMap: { '2026-06-15': 5_000 },
  })['2026-06-15'];

  test('toward goals, days, best efforts or calories', () => {
    assert.deepEqual(realWalks([ride, walk, { ...walk, deletedAt: 5 }]).map(({ id }) => id), ['walk']);
    assert.deepEqual(facts([ride, walk]), facts([walk]));
    // Only a ride that day: nothing is known about walking, so no goal fails or passes by it.
    assert.deepEqual(facts([ride]), { steps: 5_000, targetSteps: 8_000, walkKm: null, walkMin: null });
    const day = { dateKey: '2026-06-15', healthConnectSteps: null, healthConnectDistanceM: null, sensorSteps: 5_000 };
    assert.deepEqual(mergeDaySteps({ ...day, appWalks: [ride, walk] }), mergeDaySteps({ ...day, appWalks: [walk] }));
    assert.equal(mergeDaySteps({ ...day, sensorSteps: null, appWalks: [ride] }), null);
    assert.deepEqual(bestEfforts([ride, walk], {}), bestEfforts([walk], {}));
    assert.equal(nonWalkSteps(5_000, [ride, walk]), 1_000);
  });

  test('until its owner says it was a walk', () => {
    const confirmed = { ...ride, confirmedWalk: true };
    assert.equal(facts([confirmed]).walkKm, 9);
    assert.equal(bestEfforts([confirmed], {}).longestWalkM, 9_000);
  });
});

describe('saving what is known', () => {
  function memory(): WalkStoreBackend & { indexes: Map<string, string> } {
    const [indexes, queues, routes] = [new Map<string, string>(), new Map<string, string>(), new Map<string, string>()];
    return {
      indexes,
      readIndex: async (scope) => indexes.get(scope) ?? null,
      writeIndex: async (scope, value) => { indexes.set(scope, value); },
      readQueue: async (scope) => queues.get(scope) ?? null,
      writeQueue: async (scope, value) => { queues.set(scope, value); },
      writeRoute: async (scope, id, encoded) => { routes.set(`${scope}:${id}`, encoded); },
      readRoute: async (scope, id) => routes.get(`${scope}:${id}`) ?? null,
      deleteRoute: async (scope, id) => { routes.delete(`${scope}:${id}`); },
    };
  }
  /** `forgets`: a server from before the two fields, which drops them. */
  function backup(forgets = false) {
    const saved = new Map<string, Record<string, unknown>>();
    const server: WalkBackupServer = {
      upsertWalk: async (walk) => {
        const { stepsCounted, confirmedWalk, ...rest } = walk;
        saved.set(walk.id, forgets ? rest : { ...rest, stepsCounted, confirmedWalk });
      },
      deleteWalk: async (id) => { saved.delete(id); },
      changes: async (after) => ({ walks: after ? [] : [...saved.values()], deleted: [], after: 1, more: false }),
    };
    return { saved, server };
  }

  test('a walk keeps both facts on its way to the backup and back, and old ones stay unknown', () => {
    const ride = walkOf(9_000, 25, 0, { confirmedWalk: true });
    const back = deserializeWalk(JSON.parse(JSON.stringify(serializeWalk(ride))));
    assert.deepEqual([back.stepsCounted, back.confirmedWalk], [true, true]);
    const { stepsCounted: _, ...old } = ride;
    assert.ok(!('stepsCounted' in serializeWalk(old)));
    assert.equal(isRide(deserializeWalk({ ...serializeWalk(old), confirmedWalk: undefined })), false);
    assert.equal(deserializeWalk({ ...serializeWalk(old), stepsCounted: 'yes' }).stepsCounted, undefined);
  });

  test('"It was a walk" is kept on the phone and in the backup', async () => {
    const backend = memory();
    const store = createWalkStore(backend);
    const { saved, server } = backup();
    await store.attach('me');
    await store.saveFinishedWalk(walkOf(9_000, 25, 0, { id: 'ride' }));
    assert.equal(isRide(store.getSnapshot().walks[0]), true);
    await store.confirmWalk('ride');
    assert.equal(isRide(store.getSnapshot().walks[0]), false);
    await store.sync(server);
    assert.equal(saved.get('ride')?.confirmedWalk, true);

    const reopened = createWalkStore(backend);
    await reopened.attach('me');
    assert.equal(isRide(reopened.getSnapshot().walks[0]), false);
    const newPhone = createWalkStore(memory());
    await newPhone.attach('me');
    await newPhone.sync(server);
    assert.deepEqual([newPhone.getSnapshot().walks[0].stepsCounted, newPhone.getSnapshot().walks[0].confirmedWalk], [true, true]);
  });

  test('a newer copy from an older server does not wipe what this phone knows', async () => {
    const store = createWalkStore(memory());
    const { saved, server } = backup(true);
    await store.attach('me');
    const ride = walkOf(9_000, 25, 0, { id: 'ride' });
    await store.saveFinishedWalk(ride);
    await store.sync({ ...server, changes: async () => ({ walks: [], deleted: [], after: 0, more: false }) });
    saved.set('ride', { ...saved.get('ride'), title: 'Renamed elsewhere', updatedAt: ride.updatedAt + 1 });
    await store.sync(server);
    const [walk] = store.getSnapshot().walks;
    assert.equal(walk.title, 'Renamed elsewhere');
    assert.equal(isRide(walk), true);
  });
});

test('the layers that show map tiles leave out the plain background', () => {
  const style = { layers: [{ id: 'background', type: 'background' }, { id: 'water', source: 'openmaptiles' }, { id: 'road', source: 'openmaptiles' }] };
  assert.deepEqual(tileLayerIds(JSON.stringify(style)), ['water', 'road']);
  assert.deepEqual(tileLayerIds('{}'), []);
  assert.deepEqual(tileLayerIds('not json'), []);
});
