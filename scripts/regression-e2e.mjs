#!/usr/bin/env node
/**
 * Full End-to-End Regression Suite for Progress Graph.
 * Verifies every existing (v1.0) and new (v1.1) feature against a running Next.js server
 * backed by Neon Postgres, then cleans up the temporary QA user so DB stays spotless.
 *
 * Usage:
 *   node scripts/regression-e2e.mjs [baseUrl]
 *   (If baseUrl is omitted, starts `pnpm --filter @progress-graph/web start -p 3199` automatically.)
 */
import { deepStrictEqual } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

async function main() {
  const explicitBase = process.argv[2];
  let srv = null;
  const base = explicitBase || 'http://127.0.0.1:3199';
  const qaEmail = `qa-regression-${Date.now()}@example.com`;
  const qaUserIds = [];

  try {
    if (!explicitBase) {
      srv = spawn('pnpm', ['--filter', '@progress-graph/web', 'start', '-p', '3199'], {
        cwd: repoRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      for (let i = 0; i < 45; i++) {
        try {
          const r = await fetch(`${base}/api/health`);
          if (r.ok) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    const assert = (cond, msg) => {
      if (!cond) throw new Error(`REGRESSION FAIL: ${msg}`);
    };
    const results = [];
    const check = async (name, fn) => {
      const out = await fn();
      results.push(`PASS | ${name}`);
      return out;
    };

    // 1. Health, Providers, App Latest
    await check('v1.0 GET /api/health & /api/auth/providers & /api/app/latest', async () => {
      const [h, p, a] = await Promise.all([
        fetch(`${base}/api/health`).then((r) => r.json()),
        fetch(`${base}/api/auth/providers`).then((r) => r.json()),
        fetch(`${base}/api/app/latest`),
      ]);
      assert(h.ok === true, 'health');
      assert(typeof p.googleEnabled === 'boolean', 'providers');
      assert(a.status === 200 || a.status === 502, `app/latest status ${a.status}`);
    });

    // 2. Auth (Register, Cookie + Bearer)
    let token;
    let cookieHeader;
    await check('v1.0 Auth Register + Cookie + Bearer /api/auth/me', async () => {
      const r = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: qaEmail, password: 'RegressionPassword123!', name: 'Regression Bot' }),
      });
      const d = await r.json();
      assert(r.status === 201 && d.token && d.user?.id, `register ${r.status}`);
      token = d.token;
      qaUserIds.push(d.user.id);
      const sc = r.headers.get('set-cookie');
      assert(sc && sc.includes('pg_session='), 'set-cookie');
      cookieHeader = sc.split(';')[0];

      const [r1, r2] = await Promise.all([
        fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${base}/api/auth/me`, { headers: { Cookie: cookieHeader } }),
      ]);
      assert(r1.status === 200 && r2.status === 200, 'me bearer & cookie');
    });

    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    // The server dates new goals by the real clock, so a fixed date falls out of the chart window.
    const localKey = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const today = localKey(new Date());
    const yesterday = localKey(new Date(Date.now() - 86_400_000));

    // 3. v1.1 Collections CRUD
    let cStudy;
    let cGym;
    await check('v1.1 Collections CRUD (Study Sprint + Gym Routine)', async () => {
      const mkCol = async (body) => {
        const r = await fetch(`${base}/api/collections`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(body),
        });
        const d = await r.json();
        assert(r.status === 201 && d.collection?.id, `create collection ${r.status} ${JSON.stringify(d)}`);
        return d.collection;
      };
      cStudy = await mkCol({
        name: 'Study Sprint',
        description: 'Complete all 4 modules',
        color: '#008A05',
        startDate: '2026-12-01',
        targetDate: '2026-12-20',
      });
      cGym = await mkCol({
        name: 'Gym Routine',
        color: '#111111',
      });

      const listRes = await fetch(`${base}/api/collections?dateKey=${today}`, { headers: authHeaders });
      const listData = await listRes.json();
      assert(listRes.ok && listData.collections.length === 2, 'list collections');
    });

    // 4. Goals (attached to Collections + ungrouped) & Weighted Check-ins
    let gStudy;
    let gGym;
    await check('v1.0/v1.1 Goals + Check-ins + Combined vs Isolated Collection Momentum', async () => {
      const mkGoal = async (body) => {
        const r = await fetch(`${base}/api/goals`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(body),
        });
        const d = await r.json();
        assert(r.status === 201 && d.goal?.id, `create goal ${r.status}`);
        return d.goal;
      };
      gStudy = await mkGoal({
        title: 'Deep Reading Practice',
        category: 'Study',
        cadence: 'daily',
        weight: 9,
        collectionId: cStudy.id,
      });
      gGym = await mkGoal({
        title: 'Push Day Workout',
        category: 'Fitness',
        cadence: 'daily',
        weight: 6,
        collectionId: cGym.id,
      });

      const ci = async (goalId, periodKey, status) => {
        const r = await fetch(`${base}/api/checkins`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ goalId, periodKey, status }),
        });
        assert(r.ok, `checkin ${r.status}`);
      };

      // Crush Gym (+6), miss Study (-9) -> Combined overall MUST decline (-3), Gym MUST climb (+6)
      await ci(gGym.id, today, 'done');
      await ci(gStudy.id, today, 'not_done');

      const [allRes, gymRes, studyRes] = await Promise.all([
        fetch(`${base}/api/analytics?range=30d&cadence=all&dateKey=${today}`, { headers: authHeaders }).then((r) => r.json()),
        fetch(`${base}/api/collections/${cGym.id}?range=30d&dateKey=${today}`, { headers: authHeaders }).then((r) => r.json()),
        fetch(`${base}/api/collections/${cStudy.id}?range=30d&dateKey=${today}`, { headers: authHeaders }).then((r) => r.json()),
      ]);

      assert(allRes.summary.netDelta < 0, `combined should decline when Study missed: ${allRes.summary.netDelta}`);
      assert(gymRes.summary.netDelta > 0, `gym isolated should climb: ${gymRes.summary.netDelta}`);
      assert(studyRes.summary.netDelta < 0, `study isolated should decline: ${studyRes.summary.netDelta}`);
      assert(typeof allRes.summary.bestStreakDays === 'number', 'bestStreakDays present');
      assert(Array.isArray(allRes.heatmap) && allRes.heatmap.length > 0, 'heatmap present');
      assert(Array.isArray(allRes.weekdayPattern) && allRes.weekdayPattern.length === 7, 'weekdayPattern 7 days');
      assert(allRes.outcomeDistribution && typeof allRes.outcomeDistribution.doneCount === 'number', 'outcomeDistribution present');
      assert(Array.isArray(allRes.collectionSummaries) && allRes.collectionSummaries.length === 2, 'collectionSummaries present');
      const wcr = allRes.summary.weightedCompletionRate;
      assert(wcr === null || typeof wcr === 'number', `weightedCompletionRate present: ${wcr}`);
      for (const [name, res] of [['analytics', allRes], ['collection', gymRes]]) {
        const ghost = res.ghost;
        assert(ghost && typeof ghost.available === 'boolean', `${name} 30d ghost present`);
        if (ghost.available) {
          assert(ghost.points.length === res.points.length && ghost.shift.unit === 'day' && ghost.shift.amount === 30, `${name} 30d ghost aligned`);
        } else {
          assert(ghost.reason === 'no_history', `${name} 30d ghost reason: ${ghost.reason}`);
        }
      }
      const allRange = await fetch(`${base}/api/analytics?range=all&cadence=all&dateKey=${today}`, { headers: authHeaders }).then((r) => r.json());
      assert(allRange.ghost?.available === false && allRange.ghost.reason === 'all_range', `range=all ghost: ${JSON.stringify(allRange.ghost)}`);
    });

    // 5. Daily Notes
    await check('v1.0 Daily Notes upsert & fetch', async () => {
      const r1 = await fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today, content: 'Regression note ok' }),
      });
      assert(r1.ok, 'note post');
      const r2 = await fetch(`${base}/api/notes?dateKey=${today}`, { headers: authHeaders });
      const d = await r2.json();
      assert(d.note?.content === 'Regression note ok', 'note get');

      // v1.3 gratitude is its own entry: saving it keeps the reflection.
      const r3 = await fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today, gratitude: 'Regression gratitude ok' }),
      });
      assert(r3.ok, 'gratitude post');
      const d2 = await (await fetch(`${base}/api/notes?dateKey=${today}`, { headers: authHeaders })).json();
      assert(d2.note?.content === 'Regression note ok', 'reflection kept after gratitude save');
      assert(d2.note?.gratitude === 'Regression gratitude ok', 'gratitude get');
    });

    // 5b. AI assistant: tables exist, nothing is configured, and private provider URLs are refused.
    await check('v1.3 AI Assistant settings + conversations', async () => {
      const rs = await fetch(`${base}/api/assistant/settings`, { headers: authHeaders });
      assert(rs.ok, 'assistant settings get');
      const sd = await rs.json();
      assert(sd.settings?.configured === false, 'assistant starts unconfigured');

      const bad = await fetch(`${base}/api/assistant/settings`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ baseUrl: 'https://169.254.169.254/v1', model: 'x', apiKey: 'sk-test' }),
      });
      assert(bad.status === 400, `private provider URL refused (got ${bad.status})`);

      const rc = await fetch(`${base}/api/assistant/conversations`, { method: 'POST', headers: authHeaders, body: '{}' });
      assert(rc.ok, `conversation create (got ${rc.status})`);
      const rl = await (await fetch(`${base}/api/assistant/conversations`, { headers: authHeaders })).json();
      assert(Array.isArray(rl.conversations) && rl.conversations.length === 1, 'conversation listed');
    });

    // 6. Nutrition, Saved Meals, Copy Yesterday, Water, Weight
    await check('v1.0 Nutrition (Targets, Foods, Logs, Copy Yesterday, Saved Meals, Water, Weight)', async () => {
      const rt = await fetch(`${base}/api/nutrition/targets`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ calories: 2300, protein: 170, carbs: 230, fat: 70, waterMl: 3000 }),
      });
      assert(rt.ok, 'targets');

      const rf = await fetch(`${base}/api/nutrition/foods?q=oats`, { headers: authHeaders });
      const fd = await rf.json();
      assert(rf.ok && fd.foods.length > 0, 'starter foods');

      const rcf = await fetch(`${base}/api/nutrition/foods`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Protein Bowl', servingLabel: '1 bowl', category: 'Meal', calories: 500, protein: 45, carbs: 50, fat: 12, isFavorite: true }),
      });
      const cfd = await rcf.json();
      assert(rcf.status === 201 && cfd.food?.id, 'custom food');

      const rl = await fetch(`${base}/api/nutrition/logs`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: yesterday, mealType: 'breakfast', name: 'Eggs', calories: 300, protein: 24, carbs: 2, fat: 20 }),
      });
      assert(rl.status === 201, 'log yesterday');

      const rcopy = await fetch(`${base}/api/nutrition/logs/copy-yesterday`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today }),
      });
      const cd = await rcopy.json();
      assert(rcopy.ok && cd.copiedCount === 1, 'copy yesterday');

      const rm = await fetch(`${base}/api/nutrition/meals`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Gym Meal', items: [{ foodItemId: cfd.food.id, quantity: 1 }] }),
      });
      const md = await rm.json();
      assert(rm.status === 201 && md.meal?.id, 'saved meal');

      const rml = await fetch(`${base}/api/nutrition/meals/${md.meal.id}/log`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today, mealType: 'lunch' }),
      });
      assert(rml.status === 201, 'log saved meal');

      const rw = await fetch(`${base}/api/nutrition/water`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today, amountMl: 500 }),
      });
      assert(rw.status === 201, 'water');

      const rwt = await fetch(`${base}/api/body/weight`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ dateKey: today, weightKg: 73.5 }),
      });
      assert(rwt.ok, 'weight');

      const rnl = await fetch(`${base}/api/nutrition/logs?dateKey=${today}`, { headers: authHeaders });
      const nld = await rnl.json();
      assert(nld.summary.calories === 800 && nld.summary.waterMl === 500 && nld.weightLog?.weightKg === 73.5, 'nutrition summary');
    });

    // 7. Reminders & Widget Summary
    await check('v1.0/v1.1 Reminders CRUD + /api/widget/summary', async () => {
      const rr = await fetch(`${base}/api/reminders`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ title: 'Morning Study Block', channel: 'goal', timeOfDay: '09:00', daysOfWeek: [1, 2, 3, 4, 5], enabled: true }),
      });
      const rd = await rr.json();
      assert(rr.status === 201 && rd.reminder?.id, 'reminder create');

      const rwg = await fetch(`${base}/api/widget/summary?dateKey=${today}`, { headers: authHeaders });
      const wgd = await rwg.json();
      assert(rwg.ok && Array.isArray(wgd.sparkline7d) && wgd.sparkline7d.length === 7, 'widget summary');
      assert(typeof wgd.bestStreakDays === 'number', 'widget bestStreakDays');
      assert(typeof wgd.waterTargetMl === 'number', 'widget waterTargetMl');
    });

    // 8. v1.1 Feature Preferences & Pro Gym Tracker
    await check('v1.1 Preferences (gymEnabled/nutritionEnabled/kg-lb) & Gym Workouts/Sets/Analytics', async () => {
      const rp1 = await fetch(`${base}/api/preferences`, { headers: authHeaders });
      const pd1 = await rp1.json();
      assert(rp1.ok && pd1.preferences.gymEnabled === true && pd1.preferences.weightUnit === 'kg', 'prefs default');

      const rp2 = await fetch(`${base}/api/preferences`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ weightUnit: 'lb', gymEnabled: true }),
      });
      const pd2 = await rp2.json();
      assert(rp2.ok && pd2.preferences.weightUnit === 'lb', 'prefs update');

      const rex = await fetch(`${base}/api/gym/exercises?muscleGroup=chest`, { headers: authHeaders });
      const exd = await rex.json();
      assert(rex.ok && exd.exercises.length >= 5, 'starter gym exercises');

      const bench = exd.exercises[0];
      const rwo = await fetch(`${base}/api/gym/workouts`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          title: 'Push Day',
          dateKey: today,
          durationMin: 55,
          sets: [
            { exerciseId: bench.id, weightKg: 80, reps: 8, isWarmup: false },
            { exerciseId: bench.id, weightKg: 85, reps: 6, isWarmup: false },
          ],
        }),
      });
      const wod = await rwo.json();
      assert(rwo.status === 201 && wod.workout?.id && wod.workout.sets.length === 2, `create workout ${rwo.status}`);

      const rga = await fetch(`${base}/api/gym/analytics?exerciseId=${encodeURIComponent(bench.id)}&range=90d&dateKey=${today}`, {
        headers: authHeaders,
      });
      const gad = await rga.json();
      assert(rga.ok && gad.summary.totalWorkouts === 1 && gad.exerciseProgress?.personalRecords?.maxWeightKg === 85, 'gym analytics PR');
    });

    // 9. Offline create replays
    await check('v1.1.4 Idempotent Replay Check', async () => {
      const dateKey = '2026-12-01';
      const water = { id: randomUUID(), dateKey, amountMl: 250 };
      const log = {
        id: randomUUID(), dateKey, mealType: 'breakfast', name: 'Offline breakfast',
        calories: 300, protein: 24, carbs: 2, fat: 20,
      };
      const [earlierId, laterId] = [randomUUID(), randomUUID()].sort();
      const set = { id: laterId, exerciseId: 'barbell-bench-press', weightKg: 80, reps: 8 };
      const workout = {
        id: randomUUID(), dateKey, title: 'Offline workout',
        sets: [
          { exerciseId: set.exerciseId, weightKg: 40, reps: 8 },
          set,
          { ...set, id: earlierId, setNumber: 2 },
        ],
      };
      const post = (endpoint, payload, headers = authHeaders) => fetch(`${base}/api/${endpoint}`, {
        method: 'POST', headers, body: JSON.stringify(payload),
      });
      const get = async (endpoint, headers = authHeaders) => {
        const response = await fetch(`${base}/api/${endpoint}?dateKey=${dateKey}`, { headers });
        assert(response.ok, `${endpoint} list: ${response.status}`);
        return response.json();
      };
      const replay = async (endpoint, payload, key, concurrent = false) => {
        const first = post(endpoint, payload);
        const [created, repeated] = concurrent
          ? await Promise.all([first, post(endpoint, payload)])
          : [await first, await post(endpoint, payload)];
        assert(created.ok && repeated.ok, `${endpoint} replay: ${created.status}, ${repeated.status}`);
        const saved = (await created.json())[key];
        assert(saved?.id === payload.id, `${endpoint} saved client ID`);
        deepStrictEqual((await repeated.json())[key], saved, `${endpoint} returns the saved record on replay`);
        return saved;
      };

      const savedWater = await replay('nutrition/water', water, 'waterLog');
      const savedLog = await replay('nutrition/logs', log, 'log');
      const savedWorkout = await replay('gym/workouts', workout, 'workout', true);
      deepStrictEqual(savedWorkout.sets.map(({ setNumber }) => setNumber), [1, 2, 2]);
      deepStrictEqual(savedWorkout.sets.slice(1).map(({ id }) => id), [earlierId, laterId], 'nested set IDs are ordered');

      const nutrition = await get('nutrition/logs');
      deepStrictEqual(nutrition.waterLogs, [savedWater], 'one water log persisted');
      deepStrictEqual(nutrition.logs, [savedLog], 'one calorie log persisted');
      deepStrictEqual((await get('gym/workouts')).workouts, [savedWorkout], 'one workout and its original sets persisted');

      const removed = await fetch(`${base}/api/gym/sets/${set.id}`, { method: 'DELETE', headers: authHeaders });
      assert(removed.ok, 'remove one set to simulate a partial workout');
      const repaired = await post('gym/workouts', workout);
      assert(repaired.ok, `repair incomplete workout: ${repaired.status}`);
      const repairedWorkout = (await repaired.json()).workout;
      deepStrictEqual(repairedWorkout.sets.map(({ id, setNumber }) => [id, setNumber]), [
        [savedWorkout.sets[0].id, 1], [earlierId, 2], [laterId, 2],
      ], 'replay repairs only the missing set');
      deepStrictEqual((await get('gym/workouts')).workouts, [repairedWorkout], 'the repaired workout persisted');

      const added = { ...set, id: randomUUID() };
      await replay(`gym/workouts/${workout.id}/sets`, added, 'set');

      const registered = await fetch(`${base}/api/auth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `other-${qaEmail}`, password: 'RegressionPassword123!', name: 'Other Regression Bot' }),
      });
      const other = await registered.json();
      assert(registered.status === 201 && other.token && other.user?.id, 'register second QA user');
      qaUserIds.push(other.user.id);
      const otherHeaders = { ...authHeaders, Authorization: `Bearer ${other.token}` };
      for (const [endpoint, payload] of [
        ['nutrition/water', water], ['nutrition/logs', log], ['gym/workouts', workout],
        ['gym/workouts', { ...workout, id: randomUUID() }],
      ]) {
        const collision = await post(endpoint, payload, otherHeaders);
        assert(collision.status === 409, `${endpoint} cross-user collision: ${collision.status}`);
        deepStrictEqual(await collision.json(), { error: 'Conflict' });
      }
      const otherNutrition = await get('nutrition/logs', otherHeaders);
      deepStrictEqual(otherNutrition.waterLogs, []);
      deepStrictEqual(otherNutrition.logs, []);
      deepStrictEqual((await get('gym/workouts', otherHeaders)).workouts, []);
    });

    // 10. SSR Render Check for all pages
    await check('v1.0/v1.1 All Web Pages Render HTTP 200', async () => {
      for (const p of ['/login', '/register']) {
        const r = await fetch(`${base}${p}`);
        assert(r.status === 200, `${p} -> ${r.status}`);
      }
      for (const p of ['/', '/plans', '/gym', '/nutrition', '/analytics', '/profile', `/collections/${cStudy.id}`]) {
        const r = await fetch(`${base}${p}`, { headers: { Cookie: cookieHeader }, redirect: 'manual' });
        const html = await r.text();
        assert(r.status === 200 && !html.includes('__next_error__'), `${p} -> ${r.status}`);
      }
    });

    console.log(results.join('\n'));
    console.log('ALL_REGRESSION_CHECKS_PASSED');
  } finally {
    if (srv) srv.kill('SIGTERM');
    if (qaUserIds.length > 0) {
      const envPath = path.join(repoRoot, 'apps/web/.env.local');
      if (fs.existsSync(envPath)) {
        const env = fs.readFileSync(envPath, 'utf8');
        const dbLine = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
        if (dbLine) {
          const { neon } = require(path.join(repoRoot, 'apps/web/node_modules/@neondatabase/serverless'));
          const sql = neon(dbLine.slice('DATABASE_URL='.length));
          await sql`DELETE FROM users WHERE id = ANY(${qaUserIds}::text[])`;
          console.log('REGRESSION_QA_USER_CLEANED_UP');
        }
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
