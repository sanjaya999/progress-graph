import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as gymAnalytics } from '@/app/api/gym/analytics/route';
import { GET as exercises, OPTIONS as exercisesPreflight, POST as createExercise } from '@/app/api/gym/exercises/route';
import { PATCH as updateSet } from '@/app/api/gym/sets/[id]/route';
import { PATCH as updateWorkout } from '@/app/api/gym/workouts/[id]/route';
import { POST as addSet } from '@/app/api/gym/workouts/[id]/sets/route';
import { GET as workouts, POST as createWorkout } from '@/app/api/gym/workouts/route';
import { GET as preferences, PUT as updatePreferences } from '@/app/api/preferences/route';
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

function request(path: string, method = 'GET', body?: unknown, auth = true) {
  return new Request(`https://progress.example/api/${path}`, {
    method,
    headers: {
      ...(auth ? { authorization } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

describe('gym & preferences route validation', () => {
  it('requires authentication on every new endpoint', async () => {
    const responses = await Promise.all([
      preferences(request('preferences', 'GET', undefined, false)),
      updatePreferences(request('preferences', 'PUT', { weightUnit: 'lb' }, false)),
      exercises(request('gym/exercises', 'GET', undefined, false)),
      workouts(request('gym/workouts', 'GET', undefined, false)),
      gymAnalytics(request('gym/analytics', 'GET', undefined, false)),
      addSet(request('gym/workouts/w/sets', 'POST', { exerciseId: 'deadlift', weightKg: 100, reps: 5 }, false), idContext('w')),
    ]);
    expect(responses.map((response) => response.status)).toEqual(responses.map(() => 401));
  });

  it('rejects invalid preference updates before querying', async () => {
    const cases = [
      updatePreferences(request('preferences', 'PUT', {})),
      updatePreferences(request('preferences', 'PUT', { weightUnit: 'stone' })),
      updatePreferences(request('preferences', 'PUT', { gymEnabled: 'false' })),
      updatePreferences(request('preferences', 'PUT', { nutritionEnabled: true, theme: 'dark' })),
      updatePreferences(request('preferences', 'PUT', { workoutSchedule: [{ label: 'Push' }] })),
      updatePreferences(request('preferences', 'PUT', { workoutSchedule: Array.from({ length: 7 }, () => ({ label: 'x'.repeat(41) })) })),
      updatePreferences(request('preferences', 'PUT', { workoutSchedule: Array.from({ length: 7 }, () => ({ label: 'Push', isRest: 'no' })) })),
    ];
    expect((await Promise.all(cases)).map((response) => response.status)).toEqual(cases.map(() => 400));
  });

  it('rejects invalid exercise filters and custom exercises', async () => {
    const cases = [
      exercises(request('gym/exercises?muscleGroup=neck')),
      exercises(request('gym/exercises?equipment=rope')),
      createExercise(request('gym/exercises', 'POST', { name: '', muscleGroup: 'legs', equipment: 'machine_leg' })),
      createExercise(request('gym/exercises', 'POST', { name: 'Belt Squat', muscleGroup: 'legs', equipment: 'belt' })),
    ];
    expect((await Promise.all(cases)).map((response) => response.status)).toEqual(cases.map(() => 400));
  });

  it('rejects malformed workouts, sets, and queries before querying', async () => {
    const cases = [
      workouts(request('gym/workouts?limit=0')),
      workouts(request('gym/workouts?dateKey=2026-02-30')),
      createWorkout(request('gym/workouts', 'POST', { title: 'Push' })),
      createWorkout(request('gym/workouts', 'POST', {
        dateKey: '2026-12-03', sets: [{ exerciseId: 'barbell-bench-press', weightKg: -5, reps: 5 }],
      })),
      updateWorkout(request('gym/workouts/w', 'PATCH', {}), idContext('w')),
      addSet(request('gym/workouts/w/sets', 'POST', { exerciseId: 'deadlift', weightKg: 100, reps: 0 }), idContext('w')),
      addSet(request('gym/workouts/w/sets', 'POST', { exerciseId: 'deadlift', weightKg: 100, reps: 5, rpe: 12 }), idContext('w')),
      updateSet(request('gym/sets/s', 'PATCH', {}), idContext('s')),
      updateSet(request('gym/sets/s', 'PATCH', { reps: 2.5 }), idContext('s')),
      gymAnalytics(request('gym/analytics?range=7d')),
      gymAnalytics(request('gym/analytics?exerciseId=')),
    ];
    const responses = await Promise.all(cases);
    expect(responses.map((response) => response.status)).toEqual(cases.map(() => 400));
    expect((await responses[3].json()).details).toEqual([expect.objectContaining({ path: 'sets.0.weightKg' })]);
  });

  it('rejects malformed client IDs for workouts and sets before querying', async () => {
    const set = { id: 'invalid', exerciseId: 'deadlift', weightKg: 100, reps: 5 };
    const workout = { id: 'invalid', dateKey: '2026-12-03', sets: [set] };
    const response = await createWorkout(request('gym/workouts', 'POST', workout));
    expect(response.status).toBe(400);
    expect((await response.json()).details).toEqual([
      expect.objectContaining({ path: 'id' }),
      expect.objectContaining({ path: 'sets.0.id' }),
    ]);

    const setResponse = await addSet(request('gym/workouts/w/sets', 'POST', set), idContext('w'));
    expect(setResponse.status).toBe(400);
    expect((await setResponse.json()).details).toEqual([expect.objectContaining({ path: 'id' })]);
  });

  it('answers CORS preflight for gym routes', async () => {
    const response = await exercisesPreflight(new Request('https://progress.example/api/gym/exercises', {
      method: 'OPTIONS', headers: { Origin: 'https://progress.example' },
    }));
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-methods')).toContain('PATCH');
  });
});
