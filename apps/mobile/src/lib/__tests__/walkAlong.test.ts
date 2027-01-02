import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { alongGraph, alongWords, clock, kilometresOf, kmAt, placeAt, seriesOf, splitRows, usualPace, wayOf } from '../walk/along.ts';
import { summarizeTrack } from '../walk/math.ts';
import { WALK_FORMAT_VERSION } from '../walk/types.ts';
import type { CleanPoint, WalkRecord } from '../walk/types.ts';

const START = Date.UTC(2026, 5, 15, 12, 0, 0);
/** North through Central Park, a point every 5 s: brisk, then slow uphill, then brisk again. */
function walked(metres: number, { pause = false, flat = false } = {}): CleanPoint[] {
  const points: CleanPoint[] = [];
  let far = 0;
  for (let at = 0; far < metres; at++) {
    const third = far / metres;
    far = points.length ? far + 5 * (third > 1 / 3 && third < 2 / 3 ? 1.2 : 1.5) : 0;
    points.push({ lat: 40.7712 + far / 111_195, lng: -73.9665, timeMs: START + at * 5_000, altitudeM: flat ? null : 20 + Math.max(0, Math.min(1, (third - 1 / 3) * 3)) * 30, segment: pause && third > 0.5 ? 1 : 0 });
  }
  return points;
}
const close = (actual: number, expected: number, slack: number) => assert.ok(Math.abs(actual - expected) <= slack, `${actual}, expected ${expected} ± ${slack}`);

describe('along a walk', () => {
  const way = wayOf(walked(3_760));

  test('the way is as long as the walk, and a place on it is where somebody was', () => {
    close(way.distanceM, 3_760, 12);
    const half = placeAt(way, way.distanceM / 2);
    close((half.lat - 40.7712) * 111_195, way.distanceM / 2, 2);
    close(half.movingMs / 1000, 3_760 / 3 / 1.5 + 3_760 / 6 / 1.2, 15);
    assert.equal(placeAt(way, -5).movingMs, 0);
    assert.equal(placeAt(way, 99_999).movingMs, way.spent.at(-1));
  });

  test('pace, height and the speed of a ride', () => {
    const pace = seriesOf(way, 'pace');
    assert.equal(pace.length, 81);
    close(pace[10], 667, 3);
    close(pace[40], 833, 4);
    const height = seriesOf(way, 'height');
    close(height[0], 20, 0.5);
    close(height[80], 50, 0.5);
    close(seriesOf(way, 'speed')[10], 5.4, 0.1);
  });

  test('a pause adds no way and no time', () => {
    const paused = walked(2_000, { pause: true }).map((point) => (point.segment ? { ...point, timeMs: point.timeMs + 900_000 } : point));
    const values = seriesOf(wayOf(paused), 'pace');
    assert.ok(Math.max(...values) < 900, String(Math.max(...values)));
  });

  test('nothing is drawn of a walk too short, or of a height nobody knows', () => {
    assert.deepEqual(seriesOf(wayOf(walked(150)), 'pace'), []);
    assert.deepEqual(seriesOf(wayOf([]), 'pace'), []);
    assert.deepEqual(seriesOf(wayOf(walked(900, { flat: true })), 'height'), []);
  });

  test('kilometres stand where they ended, fewer on a long walk', () => {
    assert.deepEqual(kilometresOf(way).map(({ km }) => km), [1, 2, 3]);
    close((kilometresOf(way)[1].lat - 40.7712) * 111_195, 2_000, 2);
    assert.deepEqual(kilometresOf(wayOf(walked(9_100))).map(({ km }) => km), [2, 4, 6, 8]);
    assert.deepEqual(kilometresOf(wayOf(walked(1_030))), [], 'not under the last dot');
  });
});

describe('its graph', () => {
  const way = wayOf(walked(3_760));
  for (const width of [288, 328, 358]) {
    test(`quicker is higher, and the usual pace is on the paper, ${width} wide`, () => {
      const pace = seriesOf(way, 'pace');
      const { graph, values } = alongGraph(pace, 'pace', { width, distanceM: way.distanceM, usual: 734 })!;
      assert.ok(graph.y(values[10]) < graph.y(values[40]));
      assert.ok(graph.target !== null && graph.y(graph.target) > graph.box.top && graph.y(graph.target) < graph.box.bottom);
      assert.ok(graph.levels.length <= 6);
      assert.deepEqual(graph.stops.map(({ index }) => kmAt(index, pace.length, way.distanceM)), ['3 km', '2 km', '1 km']);
      assert.ok(!graph.paths.line.includes('NaN'));
      assert.equal(graph.x(80), graph.box.right);
    });
  }

  test('in words, at rest and under the finger', () => {
    const whole = { pace: 711, climbM: 31.4, usual: 734 };
    const pace = seriesOf(way, 'pace');
    const height = seriesOf(way, 'height');
    assert.deepEqual(alongWords('pace', pace, way, whole, null), { figure: '11:51', unit: 'a km, on average', beside: '0:23 quicker than usual' });
    assert.equal(alongWords('pace', pace, way, { ...whole, pace: 760 }, null).beside, '0:26 slower than usual');
    assert.equal(alongWords('pace', pace, way, { ...whole, usual: null }, null).beside, 'your first walk');
    assert.equal(alongWords('pace', pace, way, { ...whole, usual: 712 }, null).beside, 'your usual pace');
    assert.deepEqual(alongWords('height', height, way, whole, null), { figure: '31', unit: 'm climbed', beside: 'highest at 50 m' });
    const at = alongWords('height', height, way, whole, 80);
    assert.match(at.unit, /^m high, 3\.7[67] km in$/);
    assert.match(at.beside, /^4\d:\d\d on the way$/);
    assert.equal(alongWords('speed', seriesOf(way, 'speed'), way, { ...whole, pace: 236 }, null).figure, '15.3');
  });
});

test('the usual pace is that of the other real walks', () => {
  const walk = (id: string, more: Partial<WalkRecord> = {}): WalkRecord => ({
    version: WALK_FORMAT_VERSION, id, title: id, startedAt: 0, endedAt: 1, dateKey: '2026-12-29', source: 'app', sourceApp: null, externalId: null, distanceM: 2_000, movingMs: 1_440_000, elapsedMs: 1_440_000, avgPaceSecPerKm: 720,
    elevationGainM: 0, elevationLossM: 0, steps: 2_700, stepsCounted: true, caloriesKcal: 1, weightKg: 70, routeEncoded: null, updatedAt: 0, deletedAt: null, ...more,
  });
  assert.equal(usualPace([walk('a')], 'a'), null);
  assert.equal(usualPace([walk('a'), walk('b')], 'a'), 720);
  assert.equal(usualPace([walk('a'), walk('b'), walk('c', { movingMs: 1_480_000 }), walk('ride', { distanceM: 9_000, movingMs: 1_800_000, steps: 10 }), walk('gone', { deletedAt: 1, movingMs: 1 })], 'a'), 730);
});

test('every kilometre, the quickest longest', () => {
  const { splits } = summarizeTrack(walked(3_760), { steps: 5_000, weightKg: 70 });
  const rows = splitRows(splits);
  assert.deepEqual(rows.map(({ name }) => name).slice(0, 3), ['Km 1', 'Km 2', 'Km 3']);
  assert.match(rows[3].name, /^0\.7\d km$/);
  assert.equal(rows.filter(({ isFastest }) => isFastest).length, 1);
  assert.equal(rows[0].isFastest, true);
  assert.ok(rows[0].length > rows[1].length && rows.every(({ length }) => length >= 0.15 && length <= 1));
  assert.deepEqual(splitRows([{ index: 1, distanceM: 1000, paceSecPerKm: 700, elevationDeltaM: -11.6 }]), [{ name: 'Km 1', length: 1, isFastest: false, paceSecPerKm: 700, climb: '−12 m' }]);
  assert.deepEqual(splitRows([]), []);
});

test('clocks', () => assert.deepEqual([24_000, 1_523_000, 3_723_000].map(clock), ['0:24', '25:23', '1:02:03']));
