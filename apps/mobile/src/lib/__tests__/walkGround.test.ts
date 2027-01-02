import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { addDays } from '../../../../../packages/core/src/periods.ts';
import { encodeRoute } from '../walk/codec.ts';
import { buildGround, fitGround, groundFacts, groundLayers, groundPath, groundWords, newGround, pickWalk, rangeStart, tripOf } from '../walk/ground.ts';
import { buildPreviewRoute } from '../walk/math.ts';
import { WALK_FORMAT_VERSION } from '../walk/types.ts';
import type { CleanPoint, WalkRecord } from '../walk/types.ts';

// Two public parks an ocean apart.
const NEW_YORK = [40.7812, -73.9665] as const;
const LONDON = [51.5073, -0.1657] as const;
const TODAY = '2027-01-01';
const M = 1 / 111_195;

/** A route through corners given in metres east and north, a point every 10 m. */
function route(corners: ReadonlyArray<readonly [number, number]>, [lat, lng]: readonly [number, number] = NEW_YORK, cutAfter = -1): CleanPoint[] {
  const points: CleanPoint[] = [];
  const wide = Math.cos((lat * Math.PI) / 180);
  corners.forEach(([x, y], index) => {
    const [px, py] = index ? corners[index - 1] : [x, y];
    const pieces = index ? Math.max(1, Math.round(Math.hypot(x - px, y - py) / 10)) : 1;
    for (let step = index ? 1 : 0; step <= (index ? pieces : 0); step++) {
      const [east, north] = [px + ((x - px) * step) / pieces, py + ((y - py) * step) / pieces];
      points.push({ lat: lat + north * M, lng: lng + (east * M) / wide, timeMs: points.length * 7_000, altitudeM: null, segment: cutAfter >= 0 && index > cutAfter ? 1 : 0 });
    }
  });
  return points;
}
const walk = (id: string, daysAgo: number, points: CleanPoint[], more: Partial<WalkRecord> = {}): WalkRecord => {
  const dateKey = addDays(TODAY, -daysAgo);
  const startedAt = Date.parse(`${dateKey}T08:00:00Z`);
  return {
    version: WALK_FORMAT_VERSION, id, title: id, startedAt, endedAt: startedAt + 1_800_000, dateKey, source: 'app', sourceApp: null, externalId: null, distanceM: 2_000, movingMs: 1_500_000, elapsedMs: 1_800_000,
    avgPaceSecPerKm: 750, elevationGainM: 0, elevationLossM: 0, steps: 2_700, caloriesKcal: 90, weightKg: 70, routeEncoded: null, hasRoute: points.length > 1,
    previewRoute: points.length > 1 ? buildPreviewRoute(points) : null, updatedAt: startedAt, deletedAt: null, ...more,
  };
};
const near = (actual: number, expected: number, slack: number, what = '') => assert.ok(Math.abs(actual - expected) <= slack, `${what} ${actual}, expected ${expected} ± ${slack}`);

const SQUARE = [[0, 0], [500, 0], [500, 500], [0, 500], [0, 0]] as const;

describe('new ground', () => {
  test('a first walk is all new, the same one again is not', () => {
    const [place] = buildGround([walk('b', 1, route(SQUARE)), walk('a', 3, route(SQUARE))]);
    assert.deepEqual(place.walks.map(({ id }) => id), ['a', 'b'], 'oldest first');
    near(place.walks[0].freshM, 2_000, 80, 'the first');
    assert.equal(place.walks[1].freshM, 0);
  });

  test('a phone that is 15 m off on the same street finds nothing new', () => {
    const [place] = buildGround([walk('a', 3, route(SQUARE)), walk('b', 1, route(SQUARE.map(([x, y]) => [x + 15, y - 15] as const)))]);
    assert.ok(place.walks[1].freshM <= 60, String(place.walks[1].freshM));
  });

  test('only the part no walk has been to counts', () => {
    const [place] = buildGround([walk('a', 3, route(SQUARE)), walk('b', 1, route([[0, 0], [500, 0], [1_200, 0]]))]);
    near(place.walks[1].freshM, 650, 60);
  });

  test('there and back counts once', () => {
    const [place] = buildGround([walk('a', 1, route([[0, 0], [1_000, 0], [0, 0]]))]);
    near(place.walks[0].freshM, 1_000, 140);
  });

  test('a pause does not draw or count what lies between', () => {
    const [place] = buildGround([walk('a', 1, route([[0, 0], [300, 0], [900, 0], [1_200, 0]], NEW_YORK, 2), {})]);
    assert.equal(place.walks[0].lines.length, 2);
  });

  test('rides, deleted walks and walks without a route are not on it', () => {
    const ride = walk('ride', 1, route(SQUARE), { stepsCounted: true, steps: 100, distanceM: 6_000, movingMs: 900_000 });
    assert.deepEqual(buildGround([ride, walk('gone', 1, route(SQUARE), { deletedAt: 5 }), walk('blind', 1, []), walk('broken', 1, [], { previewRoute: '%%' })]), []);
    assert.equal(buildGround([{ ...ride, confirmedWalk: true }]).length, 1);
  });

  test('of a finished walk, on its whole route, as lines on the map', () => {
    const before = [walk('a', 3, route(SQUARE)), walk('later', 0, route([[500, 0], [1_200, 0]]))];
    const points = route([[0, 0], [500, 0], [1_200, 0]]);
    const one = walk('b', 1, points);
    const { freshM, lines } = newGround(one, points, [...before, one]);
    near(freshM, 650, 60);
    assert.equal(lines.length, 1);
    near((lines[0].at(-1)![0] - NEW_YORK[1]) * 111_195 * Math.cos((NEW_YORK[0] * Math.PI) / 180), 1_200, 25, 'ends where the walk does');
    near(lines[0][0][1], NEW_YORK[0], 0.0002);
    assert.deepEqual(newGround(one, [], before), { freshM: 0, lines: [] });
  });
});

describe('places', () => {
  const walks = [walk('home 1', 5, route(SQUARE)), walk('away', 3, route(SQUARE, LONDON)), walk('home 2', 2, route([[0, 0], [-700, 0]])), walk('home 3', 1, route([[1_500, 0], [1_900, 0]]))];

  test('far apart are drawn apart, the one with most walks first', () => {
    const places = buildGround(walks);
    assert.deepEqual(places.map((place) => place.walks.map(({ id }) => id)), [['home 1', 'home 2', 'home 3'], ['away']]);
    near(places[1].box.right - places[1].box.left, 500, 5, 'metres are metres in London too');
    near(places[0].box.right - places[0].box.left, 2_600, 10);
  });

  test('a walk between two of them makes them one', () => {
    const line = [walk('a', 3, route([[0, 0], [200, 0]])), walk('b', 2, route([[2_500, 0], [2_700, 0]]))];
    assert.equal(buildGround(line).length, 2);
    assert.equal(buildGround([...line, walk('c', 1, route([[1_200, 0], [1_500, 0]]))]).length, 1);
  });
});

describe('the card', () => {
  const walks = [walk('old', 60, route(SQUARE)), walk('month', 20, route([[0, 0], [-800, 0]])), walk('tuesday', 3, route([[0, 0], [0, -500]]))];
  const [place] = buildGround(walks);

  test('says how much there is, and what is new', () => {
    assert.equal(rangeStart('week', TODAY), '2026-12-28');
    assert.equal(rangeStart('week', '2026-12-28'), '2026-12-28');
    assert.equal(rangeStart('week', '2026-12-27'), '2026-12-21');
    assert.equal(rangeStart('month', TODAY), '2026-12-03');
    const all = groundWords(place, 'all', TODAY, null);
    near(Number(all.figure), 3.2, 0.2);
    assert.equal(all.unit, 'km of streets walked');
    assert.match(all.beside, /^0\.[45] km new this week$/);
    near(Number(groundWords(place, 'month', TODAY, null).figure), 1.2, 0.15);
    assert.equal(groundWords(place, 'week', TODAY, null).beside, 'this week');
    assert.equal(groundWords(place, 'all', '2027-02-01', null).beside, 'nothing new this week');
    assert.equal(groundWords(place, 'all', TODAY, place.walks[1]).beside, 'on this walk');
  });

  test('counts every real walk, also without a route', () => {
    const feed = [...walks, walk('blind', 2, [], { distanceM: 5_300, fastestKmSec: 692 }), walk('short', 1, [], { distanceM: 900, fastestKmSec: null, avgPaceSecPerKm: 300 }), walk('ride', 0, [], { stepsCounted: true, steps: 10, distanceM: 9_000, movingMs: 900_000 })];
    assert.deepEqual(groundFacts(feed, 'all', TODAY).map(({ value, unit, sub }) => [value, unit, sub]), [['5', undefined, 'since Nov 2'], ['5.3', 'km', 'Dec 30'], ['11:32', undefined, 'Dec 30']]);
    assert.equal(groundFacts(feed, 'week', TODAY)[0].value, '3');
    assert.deepEqual(groundFacts([], 'month', TODAY).map(({ value, sub }) => `${value} ${sub}`), ['0 in 30 days', '– none yet', '– none yet']);
  });

  test('everything fits the card, and a short walk is not blown up', () => {
    for (const width of [288, 328, 358, 448]) {
      const fit = fitGround(place.box, width);
      const numbers = groundPath(place.walks, fit).match(/-?[\d.]+/g)!.map(Number);
      numbers.forEach((value, index) => assert.ok(index % 2 ? value >= 95 && value <= 355 : value >= 15 && value <= width - 15, `${value} on ${width}`));
    }
    assert.equal(fitGround({ left: 0, right: 40, top: 0, bottom: 10 }, 358).scale, 0.4);
  });

  test('a few walks have a drawing each, hundreds share 24', () => {
    const fit = fitGround(place.box, 358);
    assert.equal(groundLayers(place.walks, fit).length, 3);
    const many = Array.from({ length: 300 }, () => place.walks[0]);
    const layers = groundLayers(many, fit);
    assert.equal(layers.length, 24);
    assert.equal(layers.join('').length, groundPath(many, fit).length, 'and none is left out');
    assert.deepEqual(groundLayers([], fit), []);
  });

  test('a tap finds the walk, and the next one on the same street', () => {
    const [crossed] = buildGround([walk('a', 9, route([[0, 0], [1_000, 0]])), walk('b', 5, route([[0, 0], [1_000, 0]])), walk('c', 1, route([[500, -500], [500, 500]]))]);
    const fit = fitGround(crossed.box, 358);
    const at = (east: number, north: number) => [fit.x + (east - 500) * fit.scale, fit.y - north * fit.scale] as const;
    assert.equal(pickWalk(crossed.walks, fit, at(100, 0), null), 'b', 'the newest first');
    assert.equal(pickWalk(crossed.walks, fit, at(100, 0), 'b'), 'a');
    assert.equal(pickWalk(crossed.walks, fit, at(100, 0), 'a'), 'b');
    assert.equal(pickWalk(crossed.walks, fit, at(500, 400), null), 'c');
    assert.equal(pickWalk(crossed.walks, fit, at(50, 450), null), null);
  });

  test('the dot goes along the whole walk, never back in time', () => {
    const fit = fitGround(place.box, 358);
    const { at, x, y } = tripOf(place.walks[0], fit);
    assert.equal(at[0], 0);
    assert.equal(at.at(-1), 1);
    assert.ok(at.every((value, index) => index === 0 || value >= at[index - 1]));
    assert.equal(x.length, at.length);
    assert.equal(y.length, at.length);
  });
});

test('300 walks are worked out at once', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const walks = Array.from({ length: 300 }, (_, index) => {
    const corners: Array<[number, number]> = [[0, 0]];
    // Blocks of 110 m, turning left or right, about 3 km.
    for (let turn = 0; turn < 14; turn++) corners.push(turn % 2 ? [corners[turn][0], corners[turn][1] + Math.round(random() * 4 - 2) * 110] : [corners[turn][0] + Math.round(random() * 4 - 2) * 110, corners[turn][1]]);
    return walk(`w${index}`, 300 - index, route(corners.filter(([x, y], at) => at === 0 || x !== corners[at - 1][0] || y !== corners[at - 1][1])));
  });
  const before = performance.now();
  const places = buildGround(walks);
  const fit = fitGround(places[0].box, 358);
  const layers = groundLayers(places[0].walks, fit);
  const took = performance.now() - before;
  console.log(`300 walks: ${took.toFixed(0)} ms, ${Math.round(layers.join('').length / 1000)} kB of paths in ${layers.length} drawings`);
  assert.equal(places.reduce((sum, place) => sum + place.walks.length, 0), walks.filter(({ previewRoute }) => previewRoute).length);
  assert.ok(took < 800, `${took} ms`);
});

test('the preview that is drawn is the one the app keeps', () => {
  const points = route(SQUARE);
  const own = walk('a', 1, points, { previewRoute: null, routeEncoded: encodeRoute(points) });
  assert.equal(buildGround([own])[0].walks.length, 1);
});
