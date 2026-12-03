import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as analytics } from '@/app/api/analytics/route';
import { POST as register } from '@/app/api/auth/register/route';
import { GET as me } from '@/app/api/auth/me/route';
import { GET as checkIns, POST as upsertCheckIn } from '@/app/api/checkins/route';
import { GET as collections, POST as createCollection } from '@/app/api/collections/route';
import { PATCH as updateCollection } from '@/app/api/collections/[id]/route';
import { GET as goals, POST as createGoal, OPTIONS as goalsPreflight } from '@/app/api/goals/route';
import { POST as createCalorieLog } from '@/app/api/nutrition/logs/route';
import { POST as createMeal } from '@/app/api/nutrition/meals/route';
import { PUT as setTargets } from '@/app/api/nutrition/targets/route';
import { POST as createWaterLog } from '@/app/api/nutrition/water/route';
import { signSession } from '@/lib/auth';

let authorization: string;

beforeEach(async () => {
  vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://progress.example');
  authorization = `Bearer ${await signSession('test-user')}`;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function request(path: string, method = 'GET', body?: unknown) {
  return new Request(`https://progress.example/api/${path}`, {
    method,
    headers: { authorization, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('route validation', () => {
  it('returns a 401 for unauthenticated protected requests', async () => {
    const result = await me(new Request('https://progress.example/api/auth/me'));
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: 'Authentication required' });
  });

  it('returns a 400 for malformed JSON and field-level errors for invalid auth inputs', async () => {
    const malformed = await register(new Request('https://progress.example/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    }));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'Malformed JSON' });

    const invalid = await register(request('auth/register', 'POST', { email: 'invalid', password: 'short' }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).details).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'email' }),
      expect.objectContaining({ path: 'password' }),
    ]));
  });

  it('rejects invalid weights, ranges, goal status, and period keys before querying', async () => {
    const cases = [
      createGoal(request('goals', 'POST', { cadence: 'weekly', category: 'Health', title: 'Walk', weight: 11 })),
      checkIns(request('checkins?from=2026-12-03&to=2026-12-02')),
      upsertCheckIn(request('checkins', 'POST', { goalId: 'walk', status: 'pending', periodKey: '2026-W49' })),
      upsertCheckIn(request('checkins', 'POST', { goalId: 'walk', status: 'done', periodKey: '2021-W53' })),
      analytics(request('analytics?range=31d')),
      analytics(request('analytics?dateKey=2026-02-29')),
    ];
    expect((await Promise.all(cases)).map((response) => response.status)).toEqual(cases.map(() => 400));
  });

  it('rejects fractional targets and malformed saved meal items', async () => {
    const targets = await setTargets(request('nutrition/targets', 'PUT', {
      calories: 2100, protein: 120.5, carbs: 220, fat: 70, waterMl: 3000,
    }));
    expect(targets.status).toBe(400);
    const meal = await createMeal(request('nutrition/meals', 'POST', {
      name: 'Lunch', items: [{ foodItemId: 'egg', quantity: 0 }],
    }));
    expect(meal.status).toBe(400);
  });

  it('rejects malformed client IDs for calorie and water logs before querying', async () => {
    const dateKey = '2026-12-03';
    const responses = await Promise.all([
      createCalorieLog(request('nutrition/logs', 'POST', {
        id: 'invalid', dateKey, mealType: 'breakfast', name: 'Egg', calories: 80, protein: 6, carbs: 1, fat: 5,
      })),
      createWaterLog(request('nutrition/water', 'POST', { id: 'invalid', dateKey, amountMl: 250 })),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(400);
      expect((await response.json()).details).toEqual([expect.objectContaining({ path: 'id' })]);
    }
  });

  it('validates collection filters and sprint date changes before querying', async () => {
    const dates = { startDate: '2026-12-03', targetDate: '2026-12-02' };
    const cases = [
      createCollection(request('collections', 'POST', { name: 'Study', ...dates })),
      updateCollection(request('collections/study', 'PATCH', dates), { params: Promise.resolve({ id: 'study' }) }),
      collections(request('collections?includeArchived=yes')),
      goals(request('goals?collectionId=')),
      analytics(request('analytics?collectionId=')),
    ];
    expect((await Promise.all(cases)).map((response) => response.status)).toEqual(cases.map(() => 400));
  });

  it('limits credentialed CORS to the configured app origin', async () => {
    const url = 'https://progress.example/api/goals';
    const allowed = await goalsPreflight(new Request(url, {
      method: 'OPTIONS',
      headers: { Origin: 'https://progress.example', 'Access-Control-Request-Headers': 'authorization' },
    }));
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://progress.example');
    expect(allowed.headers.get('access-control-allow-headers')).toContain('Authorization');

    const denied = await goalsPreflight(new Request(url, {
      method: 'OPTIONS', headers: { Origin: 'https://outside.example' },
    }));
    expect(denied.status).toBe(403);
    expect(denied.headers.has('access-control-allow-origin')).toBe(false);
  });
});
