// Three finished walks with routes, sent as the app's own backup format. They run through a town that
// does not exist, out at sea (the map for it is drawn by the website repo's tls.mjs).
// Node runs this with --experimental-strip-types, for the app's own route codec.
import { encodeRoute } from '../../apps/mobile/src/lib/walk/codec.ts';
import { WALK_IDS } from './walk-ids.mjs';

/** `send(method, path, data)` calls the API as the made-up account. */
export async function seedWalks(send) {
  const walks = [['Evening loop', 0, 0.012, 1], ['Park and back', 2, 0.009, 2], ['Long Sunday walk', 5, 0.018, 3]];
  for (const [index, [title, daysAgo, radius, shape]] of walks.entries()) {
    const startedAt = Date.now() - daysAgo * 86_400_000 - 3 * 3_600_000;
    const metres = 2 * Math.PI * radius * 111_000 * 0.92;
    const seconds = Math.round(metres / 1.35);
    const points = Array.from({ length: 240 }, (_, i) => {
      const turn = (i / 239) * 2 * Math.PI;
      const wobble = 1 + 0.18 * Math.sin(turn * (shape + 2)) + 0.04 * Math.sin(turn * 17);
      return {
        lat: 0.02 + radius * wobble * Math.sin(turn), lng: -30.02 + radius * wobble * Math.cos(turn) * (1 - 0.1 * shape),
        timeMs: startedAt + Math.round((i / 239) * seconds * 1000), altitudeM: 12 + 9 * Math.sin(turn * 2) + 3 * Math.sin(turn * 7), segment: 0,
      };
    });
    await send('PUT', `/api/walks/${WALK_IDS[index]}`, {
      version: 1, id: WALK_IDS[index], title, startedAt, endedAt: startedAt + seconds * 1000 + 90_000,
      dateKey: new Date(startedAt).toISOString().slice(0, 10), distanceM: Math.round(metres), movingMs: seconds * 1000,
      elapsedMs: seconds * 1000 + 90_000, avgPaceSecPerKm: Math.round(seconds / (metres / 1000)), elevationGainM: 34, elevationLossM: 34,
      steps: Math.round(metres * 1.31), caloriesKcal: Math.round(metres * 0.055), weightKg: 72.4, route: encodeRoute(points),
      updatedAt: startedAt + seconds * 1000 + 90_000, deletedAt: null,
    });
  }
}
