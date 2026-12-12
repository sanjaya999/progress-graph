import { describe, expect, it } from 'vitest';
import {
  computeExerciseProgress,
  computeGymSummary,
  computeLoggedExercises,
  computeMuscleDistribution,
  computeVariationComparison,
  computeWeeklyVolume,
  computeWorkoutStreakWeeks,
  createCustomExerciseSchema,
  createWorkoutSessionSchema,
  createWorkoutSetSchema,
  createWorkoutVariationSchema,
  displayWeight,
  EQUIPMENT_TYPES,
  estimate1RM,
  exerciseListQuerySchema,
  findStarterExercise,
  flattenSessionSets,
  formatWeight,
  getLastSessionSetsByExercise,
  gymAnalyticsQuerySchema,
  KG_TO_LB,
  kgToLb,
  lbToKg,
  MUSCLE_GROUPS,
  reorderWorkoutVariationsSchema,
  splitKey,
  STARTER_EXERCISES,
  summarizeWorkoutSets,
  toKg,
  updatePreferencesSchema,
  updateWorkoutSessionSchema,
  updateWorkoutSetSchema,
  updateWorkoutVariationSchema,
  workoutListQuerySchema,
} from '../index';
import type { MuscleGroup, WorkoutSessionWithSets, WorkoutSet } from '../index';

function set(
  exerciseId: string,
  setNumber: number,
  weightKg: number,
  reps: number,
  extra: Partial<WorkoutSet> = {},
): WorkoutSet {
  const starter = findStarterExercise(exerciseId);
  return {
    exerciseId,
    exerciseName: starter?.name ?? exerciseId,
    muscleGroup: (starter?.muscleGroup ?? 'chest') as MuscleGroup,
    equipment: starter?.equipment ?? 'barbell',
    setNumber,
    weightKg,
    reps,
    isWarmup: false,
    ...extra,
  };
}

function session(id: string, dateKey: string, sets: WorkoutSet[], createdAt?: string): WorkoutSessionWithSets {
  return { id, title: 'Workout', dateKey, sets, createdAt };
}

describe('STARTER_EXERCISES', () => {
  it('has 55+ unique, valid entries across every muscle group', () => {
    expect(STARTER_EXERCISES.length).toBeGreaterThanOrEqual(55);
    expect(new Set(STARTER_EXERCISES.map((e) => e.id)).size).toBe(STARTER_EXERCISES.length);
    expect(new Set(STARTER_EXERCISES.map((e) => e.name.toLowerCase())).size).toBe(STARTER_EXERCISES.length);
    for (const entry of STARTER_EXERCISES) {
      expect(entry.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(MUSCLE_GROUPS).toContain(entry.muscleGroup);
      expect(EQUIPMENT_TYPES).toContain(entry.equipment);
    }
    for (const group of MUSCLE_GROUPS) {
      expect(STARTER_EXERCISES.some((e) => e.muscleGroup === group)).toBe(true);
    }
  });

  it('includes the classic gym machines and free-weight staples', () => {
    const names = new Set(STARTER_EXERCISES.map((e) => e.name));
    for (const name of [
      'Chest Press Machine', 'Pec Deck / Chest Fly Machine', 'Lat Pulldown Machine', 'Seated Cable Row',
      'Leg Press Machine', 'Hack Squat Machine', 'Smith Machine Squat', 'Assisted Dip Machine',
      'Ab Crunch Machine', 'Cable Woodchopper', 'Barbell Bench Press', 'Deadlift', 'Pull-Up',
      'Bulgarian Split Squat', 'Hip Thrust', 'Skull Crushers',
    ]) {
      expect(names.has(name)).toBe(true);
    }
    expect(findStarterExercise('leg-press-machine')?.equipment).toBe('machine_leg');
    expect(findStarterExercise('missing')).toBeUndefined();
  });
});

describe('weight unit conversion', () => {
  it('converts kg <-> lb losslessly', () => {
    expect(KG_TO_LB).toBe(2.20462262185);
    expect(kgToLb(100)).toBeCloseTo(220.462262185, 9);
    expect(lbToKg(kgToLb(87.5))).toBeCloseTo(87.5, 12);
    expect(kgToLb(lbToKg(225))).toBeCloseTo(225, 12);
    expect(toKg(45, 'kg')).toBe(45);
    expect(toKg(kgToLb(60), 'lb')).toBeCloseTo(60, 12);
  });

  it('rounds display values to 2 decimals', () => {
    expect(displayWeight(100, 'kg')).toBe(100);
    expect(displayWeight(100, 'lb')).toBe(220.46);
    expect(displayWeight(lbToKg(225), 'lb')).toBe(225);
    expect(displayWeight(1.25, 'kg')).toBe(1.25);
    expect(formatWeight(80, 'kg')).toBe('80 kg');
    expect(formatWeight(lbToKg(135), 'lb')).toBe('135 lb');
  });
});

describe('estimate1RM', () => {
  it('uses the Epley formula and returns the weight for singles', () => {
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 0)).toBe(100);
    expect(estimate1RM(100, 10)).toBe(133.33);
    expect(estimate1RM(80, 8)).toBe(101.33);
    expect(estimate1RM(60, 30)).toBe(120);
  });
});

describe('summarizeWorkoutSets', () => {
  it('excludes warm-up sets from volume and set counts', () => {
    expect(summarizeWorkoutSets([
      set('barbell-squat', 1, 60, 10, { isWarmup: true }),
      set('barbell-squat', 2, 100, 5),
      set('barbell-squat', 3, 100, 5),
    ])).toEqual({ totalVolumeKg: 1000, workingSetsCount: 2 });
    expect(summarizeWorkoutSets([])).toEqual({ totalVolumeKg: 0, workingSetsCount: 0 });
  });
});

describe('computeExerciseProgress', () => {
  const sessions = [
    session('s2', '2026-11-10', [
      set('barbell-bench-press', 1, 40, 10, { isWarmup: true }),
      set('barbell-bench-press', 2, 85, 5),
      set('barbell-bench-press', 3, 80, 8),
    ]),
    session('s1', '2026-11-03', [set('barbell-bench-press', 1, 80, 8), set('deadlift', 1, 180, 3)]),
    session('s3', '2026-11-10', [set('barbell-bench-press', 1, 70, 12)]),
  ];

  it('builds sorted per-day points from working sets and merges same-day sessions', () => {
    const { points, personalRecords } = computeExerciseProgress(flattenSessionSets(sessions), 'barbell-bench-press');
    expect(points).toEqual([
      { dateKey: '2026-11-03', topWeightKg: 80, estimated1RMKg: 101.33, totalVolumeKg: 640, bestReps: 8, setCount: 1 },
      { dateKey: '2026-11-10', topWeightKg: 85, estimated1RMKg: 101.33, totalVolumeKg: 425 + 640 + 840, bestReps: 12, setCount: 3 },
    ]);
    expect(personalRecords).toEqual({
      maxWeightKg: 85,
      maxEstimated1RMKg: 101.33,
      maxSessionVolumeKg: 1905,
      totalSets: 4,
    });
  });

  it('returns empty progress for unknown or warm-up-only exercises', () => {
    const empty = { points: [], personalRecords: { maxWeightKg: 0, maxEstimated1RMKg: 0, maxSessionVolumeKg: 0, totalSets: 0 } };
    expect(computeExerciseProgress(flattenSessionSets(sessions), 'leg-press-machine')).toEqual(empty);
    expect(computeExerciseProgress(flattenSessionSets([
      session('w', '2026-11-01', [set('plank', 1, 0, 60, { isWarmup: true })]),
    ]), 'plank')).toEqual(empty);
  });
});

describe('computeWeeklyVolume', () => {
  const sessions = [
    session('a', '2026-11-30', [set('leg-press-machine', 1, 100, 10), set('leg-press-machine', 2, 50, 10, { isWarmup: true })]),
    session('b', '2026-12-03', [set('lat-pulldown-machine', 1, 60, 10), set('lat-pulldown-machine', 2, 60, 10)]),
    session('c', '2026-11-20', [set('dumbbell-curl', 1, 15, 12)]),
    session('old', '2025-01-01', [set('deadlift', 1, 200, 1)]),
  ];

  it('zero-fills ISO weeks ending at the anchor week', () => {
    const points = computeWeeklyVolume(sessions, 3, '2026-12-03');
    expect(points).toEqual([
      { weekKey: '2026-W47', weekStartDateKey: '2026-11-16', totalVolumeKg: 180, sessionCount: 1, totalSets: 1 },
      { weekKey: '2026-W48', weekStartDateKey: '2026-11-23', totalVolumeKg: 0, sessionCount: 0, totalSets: 0 },
      { weekKey: '2026-W49', weekStartDateKey: '2026-11-30', totalVolumeKg: 2200, sessionCount: 2, totalSets: 3 },
    ]);
  });

  it('defaults to 12 weeks anchored on the latest session', () => {
    const points = computeWeeklyVolume(sessions);
    expect(points).toHaveLength(12);
    expect(points.at(-1)?.weekKey).toBe('2026-W49');
    expect(points.reduce((total, point) => total + point.sessionCount, 0)).toBe(3);
  });

  it('handles empty input and invalid week counts', () => {
    expect(computeWeeklyVolume([])).toEqual([]);
    expect(computeWeeklyVolume([], 2, '2026-01-01').map((p) => p.weekKey)).toEqual(['2025-W52', '2026-W01']);
    expect(() => computeWeeklyVolume(sessions, -1)).toThrow(RangeError);
  });
});

describe('computeMuscleDistribution', () => {
  it('reports working-set share and volume per muscle group', () => {
    const distribution = computeMuscleDistribution([
      set('barbell-bench-press', 1, 100, 5),
      set('barbell-bench-press', 2, 100, 5),
      set('pec-deck', 1, 40, 12, { isWarmup: true }),
      set('barbell-squat', 1, 140, 5),
      set('plank', 1, 0, 60),
    ]);
    expect(distribution).toEqual([
      { muscleGroup: 'chest', sets: 2, volumeKg: 1000, percent: 50 },
      { muscleGroup: 'legs', sets: 1, volumeKg: 700, percent: 25 },
      { muscleGroup: 'core', sets: 1, volumeKg: 0, percent: 25 },
    ]);
    expect(computeMuscleDistribution([])).toEqual([]);
  });
});

describe('getLastSessionSetsByExercise', () => {
  const sessions = [
    session('old', '2026-11-01', [set('barbell-squat', 1, 90, 8), set('leg-extension-machine', 1, 50, 12)]),
    session('new', '2026-11-08', [
      set('barbell-squat', 2, 100, 6),
      set('barbell-squat', 1, 100, 8),
      set('barbell-squat', 0, 60, 10, { isWarmup: true }),
    ], '2026-11-08T10:00:00.000Z'),
    session('later-same-day', '2026-11-08', [set('barbell-squat', 1, 105, 3)], '2026-11-08T18:00:00.000Z'),
  ];

  it('returns the most recent working sets per exercise, ordered by set number', () => {
    const previous = getLastSessionSetsByExercise(sessions);
    expect(previous['barbell-squat']).toEqual({ dateKey: '2026-11-08', sessionId: 'later-same-day', sets: [{ weightKg: 105, reps: 3 }] });
    expect(previous['leg-extension-machine']).toEqual({ dateKey: '2026-11-01', sessionId: 'old', sets: [{ weightKg: 50, reps: 12 }] });
  });

  it('can exclude the session currently being logged and preserves warm-up sets', () => {
    const previous = getLastSessionSetsByExercise(sessions, { excludeSessionId: 'later-same-day' });
    expect(previous['barbell-squat']).toEqual({
      dateKey: '2026-11-08',
      sessionId: 'new',
      sets: [{ weightKg: 100, reps: 8 }, { weightKg: 100, reps: 6 }],
      warmups: [{ weightKg: 60, reps: 10 }],
    });
  });
});

describe('streaks, summary, and logged exercises', () => {
  it('counts consecutive ISO weeks without breaking on an empty current week', () => {
    expect(computeWorkoutStreakWeeks(['2026-11-30', '2026-11-24', '2026-11-17'], '2026-12-03')).toBe(3);
    expect(computeWorkoutStreakWeeks(['2026-11-24', '2026-11-17'], '2026-12-03')).toBe(2);
    expect(computeWorkoutStreakWeeks(['2026-11-17'], '2026-12-03')).toBe(0);
    expect(computeWorkoutStreakWeeks([], '2026-12-03')).toBe(0);
  });

  it('summarizes totals for the dashboard', () => {
    const sessions = [
      session('a', '2026-12-01', [set('deadlift', 1, 150, 5), set('deadlift', 2, 60, 5, { isWarmup: true })]),
      session('b', '2026-11-25', [set('pull-up', 1, 0, 10), set('pull-up', 2, 10, 8)]),
    ];
    expect(computeGymSummary(sessions, '2026-12-03')).toEqual({
      totalWorkouts: 2, totalSets: 3, totalVolumeKg: 830, thisWeekWorkouts: 1, streakWeeks: 2,
    });
  });

  it('lists logged exercises newest first with best lifts', () => {
    const logged = computeLoggedExercises(flattenSessionSets([
      session('a', '2026-11-01', [set('deadlift', 1, 180, 3), set('deadlift', 2, 200, 1)]),
      session('b', '2026-11-08', [set('deadlift', 1, 170, 5), set('hammer-curl', 1, 20, 10, { isWarmup: true })]),
    ]));
    expect(logged).toEqual([{
      exerciseId: 'deadlift', exerciseName: 'Deadlift', muscleGroup: 'back', equipment: 'barbell',
      lastDateKey: '2026-11-08', bestWeightKg: 200, estimated1RMKg: 200, totalSets: 3,
    }]);
  });
});

describe('gym & preference schemas', () => {
  it('validates preferences updates', () => {
    expect(updatePreferencesSchema.parse({ weightUnit: 'lb' })).toEqual({ weightUnit: 'lb' });
    expect(updatePreferencesSchema.safeParse({}).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ weightUnit: 'stone' }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ gymEnabled: 'yes' }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ gymEnabled: false, extra: 1 }).success).toBe(false);
  });

  it('validates custom exercises and list queries', () => {
    expect(createCustomExerciseSchema.parse({ name: ' Belt Squat ', muscleGroup: 'legs', equipment: 'machine_leg' }))
      .toEqual({ name: 'Belt Squat', muscleGroup: 'legs', equipment: 'machine_leg' });
    expect(createCustomExerciseSchema.safeParse({ name: 'X', muscleGroup: 'neck', equipment: 'cable' }).success).toBe(false);
    expect(exerciseListQuerySchema.parse({})).toEqual({ q: '' });
    expect(exerciseListQuerySchema.safeParse({ equipment: 'rope' }).success).toBe(false);
  });

  it('validates workout sessions with optional initial sets', () => {
    const parsed = createWorkoutSessionSchema.parse({
      dateKey: '2026-12-03',
      sets: [{ exerciseId: 'barbell-squat', weightKg: 100, reps: 5 }],
    });
    expect(parsed.title).toBe('Workout');
    expect(parsed.sets[0].isWarmup).toBe(false);
    expect(createWorkoutSessionSchema.parse({ title: 'Legs', dateKey: '2026-12-03' }).sets).toEqual([]);
    expect(createWorkoutSessionSchema.safeParse({ dateKey: '2026-13-01' }).success).toBe(false);
    expect(createWorkoutSessionSchema.safeParse({ dateKey: '2026-12-03', durationMin: 2000 }).success).toBe(false);
    expect(updateWorkoutSessionSchema.safeParse({}).success).toBe(false);
    expect(updateWorkoutSessionSchema.parse({ notes: null })).toEqual({ notes: null });
    const sets = updateWorkoutSessionSchema.parse({ sets: [{ exerciseId: 'lat-pulldown-machine', weightKg: 40, reps: 10 }] }).sets;
    expect(sets).toEqual([{ exerciseId: 'lat-pulldown-machine', weightKg: 40, reps: 10, isWarmup: false }]);
    expect(updateWorkoutSessionSchema.parse({ sets: [] })).toEqual({ sets: [] });
  });

  it('accepts optional UUIDs for sessions and sets', () => {
    const id = '16765529-26e8-4ca9-9594-35c90b31210a';
    const setId = 'e784870c-d019-4a07-9272-b1182db0e3a0';
    const set = { id: setId, exerciseId: 'barbell-squat', weightKg: 100, reps: 5 };
    const session = { id, dateKey: '2026-12-03', sets: [set] };

    expect(createWorkoutSessionSchema.parse(session)).toMatchObject({ id, sets: [{ id: setId }] });
    expect(createWorkoutSetSchema.parse(set).id).toBe(setId);
    expect(createWorkoutSessionSchema.safeParse({ ...session, id: 'invalid' }).error?.issues[0]?.path).toEqual(['id']);
    const invalidSet = { ...set, id: 'invalid' };
    expect(createWorkoutSetSchema.safeParse(invalidSet).error?.issues[0]?.path).toEqual(['id']);
    expect(createWorkoutSessionSchema.safeParse({ ...session, sets: [invalidSet] }).error?.issues[0]?.path)
      .toEqual(['sets', 0, 'id']);
  });

  it('validates sets', () => {
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'plank', weightKg: 0, reps: 60 }).success).toBe(true);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: -1, reps: 5 }).success).toBe(false);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: 50, reps: 0 }).success).toBe(false);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: 50, reps: 5.5 }).success).toBe(false);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: 50, reps: 5, rpe: 8.5 }).success).toBe(true);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: 50, reps: 5, rpe: 11 }).success).toBe(false);
    expect(createWorkoutSetSchema.safeParse({ exerciseId: 'x', weightKg: 50, reps: 5, muscleGroup: 'neck' }).success).toBe(false);
    expect(updateWorkoutSetSchema.safeParse({}).success).toBe(false);
    expect(updateWorkoutSetSchema.parse({ rpe: null })).toEqual({ rpe: null });
  });

  it('validates list and analytics queries', () => {
    expect(workoutListQuerySchema.parse({})).toEqual({ limit: 30 });
    expect(workoutListQuerySchema.parse({ limit: '5' })).toEqual({ limit: 5 });
    expect(workoutListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(workoutListQuerySchema.safeParse({ limit: 'abc' }).success).toBe(false);
    expect(gymAnalyticsQuerySchema.parse({})).toEqual({ range: '90d' });
    expect(gymAnalyticsQuerySchema.safeParse({ range: '7d' }).success).toBe(false);
  });
});

describe('workout variations', () => {
  const A = '0f3f8a8e-0000-4000-8000-00000000000a';
  const B = '0f3f8a8e-0000-4000-8000-00000000000b';
  const variations = [
    { id: B, split: 'Pull', name: 'Pull B', position: 1 },
    { id: A, split: ' pull ', name: 'Pull A', position: 0 },
    { id: 'push-a', split: 'Push', name: 'Push A', position: 0 },
  ];
  const pulldown = (weightKg: number, reps: number, extra: Partial<WorkoutSet> = {}) =>
    set('lat-pulldown-machine', 1, weightKg, reps, extra);
  const tagged = (id: string, dateKey: string, variationId: string | null, sets: WorkoutSet[], title = 'Pull') =>
    ({ ...session(id, dateKey, sets), title, variationId });

  it('matches split labels ignoring case and spacing', () => {
    expect(splitKey('  Upper   Body ')).toBe('upper body');
    expect(splitKey('PULL')).toBe(splitKey('pull'));
  });

  it('compares volume per variation, counting each training day once', () => {
    const comparison = computeVariationComparison([
      tagged('a1', '2026-11-02', A, [pulldown(50, 10), pulldown(20, 10, { isWarmup: true })]),
      tagged('a2', '2026-11-16', A, [pulldown(50, 10)]),
      // Two saves on one day are one session of 600 + 200.
      tagged('a3', '2026-11-30', A, [pulldown(60, 10)], 'Workout'),
      tagged('a4', '2026-11-30', A, [pulldown(20, 10)], 'Cable row'),
      tagged('b1', '2026-11-09', B, [pulldown(40, 10)]),
      tagged('n1', '2026-10-26', null, [pulldown(45, 10)], ' pull '),
      tagged('other', '2026-11-03', null, [pulldown(45, 10)], 'Push'),
      tagged('empty', '2026-11-20', B, [pulldown(20, 10, { isWarmup: true })]),
    ], variations, 'Pull');

    expect(comparison.split).toBe('Pull');
    expect(comparison.variations.map((v) => v.variationId)).toEqual([A, B, null]);
    const [a, b, none] = comparison.variations;
    expect(a).toEqual({
      variationId: A,
      name: 'Pull A',
      sessionCount: 3,
      lastDateKey: '2026-11-30',
      averageVolumeKg: 600,
      changePercent: 60,
      series: [
        { dateKey: '2026-11-02', volumeKg: 500 },
        { dateKey: '2026-11-16', volumeKg: 500 },
        { dateKey: '2026-11-30', volumeKg: 800 },
      ],
    });
    expect(b).toMatchObject({ sessionCount: 1, averageVolumeKg: 400, changePercent: null, lastDateKey: '2026-11-09' });
    expect(none).toMatchObject({ name: null, sessionCount: 1, averageVolumeKg: 450 });
  });

  it('lists every variation of the split, even before its first session', () => {
    const { variations: stats } = computeVariationComparison([], variations, 'pull');
    expect(stats).toEqual([
      { variationId: A, name: 'Pull A', sessionCount: 0, lastDateKey: null, averageVolumeKg: 0, changePercent: null, series: [] },
      { variationId: B, name: 'Pull B', sessionCount: 0, lastDateKey: null, averageVolumeKg: 0, changePercent: null, series: [] },
    ]);
  });

  it('reports a drop as a negative change', () => {
    const { variations: [a] } = computeVariationComparison([
      tagged('a1', '2026-11-02', A, [pulldown(50, 10)]),
      tagged('a2', '2026-11-09', A, [pulldown(40, 10)]),
    ], variations, 'Pull');
    expect(a?.changePercent).toBe(-20);
  });

  it('tags strength points with the variation of the day’s best set', () => {
    const { points } = computeExerciseProgress(flattenSessionSets([
      tagged('a1', '2026-11-02', A, [pulldown(50, 10)]),
      tagged('b1', '2026-11-02', B, [pulldown(60, 10)]),
      tagged('n1', '2026-11-09', null, [pulldown(55, 10)]),
    ]), 'lat-pulldown-machine');
    expect(points.map((point) => point.variationId)).toEqual([B, null]);
  });

  it('validates variations', () => {
    const machine = { exerciseId: 'lat-pulldown-machine', exerciseName: 'Lat pulldown', muscleGroup: 'back', equipment: 'machine_pull', sets: 3 };
    expect(createWorkoutVariationSchema.parse({ split: ' Pull ', name: ' Pull A ', exercises: [machine] })).toEqual({
      split: 'Pull', name: 'Pull A', exercises: [{ ...machine, warmupSets: 0 }],
    });
    expect(createWorkoutVariationSchema.parse({ split: 'Pull', name: 'Pull A' }).exercises).toEqual([]);
    expect(createWorkoutVariationSchema.safeParse({ split: 'Pull', name: 'Pull A', exercises: [machine, machine] }).success).toBe(false);
    expect(createWorkoutVariationSchema.safeParse({ split: '', name: 'Pull A' }).success).toBe(false);
    expect(createWorkoutVariationSchema.safeParse({ split: 'Pull', name: 'Pull A', exercises: [{ ...machine, sets: 0 }] }).success).toBe(false);
    expect(updateWorkoutVariationSchema.safeParse({}).success).toBe(false);
    expect(updateWorkoutVariationSchema.parse({ isDefault: true })).toEqual({ isDefault: true });
    expect(reorderWorkoutVariationsSchema.safeParse({ ids: [A, A] }).success).toBe(false);
  });

  it('accepts a variation on workouts and keeps old bodies valid', () => {
    expect(createWorkoutSessionSchema.parse({ dateKey: '2026-12-03', variationId: A }).variationId).toBe(A);
    expect(createWorkoutSessionSchema.parse({ dateKey: '2026-12-03' })).not.toHaveProperty('variationId');
    expect(updateWorkoutSessionSchema.parse({ variationId: null })).toEqual({ variationId: null });
    expect(createWorkoutSessionSchema.safeParse({ dateKey: '2026-12-03', variationId: 'pull-a' }).success).toBe(false);
  });
});
