import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { OfflineSnapshot } from '../local/snapshot.ts';
import { importIntoAccount } from '../onlineImport.ts';
import type { ImportClient, ImportLedger, ImportProgress, LedgerStore } from '../onlineImport.ts';

const CREATED = '2026-12-01T08:00:00.000Z';

function snapshot(): OfflineSnapshot {
  return {
    format: 'progress-graph.offline',
    version: 1,
    exportedAt: '2026-12-08T10:00:00.000Z',
    profile: { id: 'profile-1', name: 'Asha', createdAt: CREATED, timeZone: 'Asia/Kathmandu' },
    data: {
      collections: [{ id: 'c-old', name: 'Health', color: '#008A05', createdAt: CREATED, archivedAt: null }],
      goals: [
        {
          id: 'g-old',
          title: 'Walk',
          category: 'health',
          cadence: 'daily',
          weight: 2,
          collectionId: 'c-old',
          createdAt: CREATED,
          sortOrder: 0,
        },
        {
          id: 'g-archived',
          title: 'Old habit',
          category: 'misc',
          cadence: 'weekly',
          weight: 1,
          createdAt: CREATED,
          archivedAt: '2026-12-02T00:00:00.000Z',
          sortOrder: 1,
        },
      ],
      checkIns: [{ id: 'ci-1', goalId: 'g-old', periodKey: '2026-12-07', status: 'done', note: null }],
      notes: [{ dateKey: '2026-12-07', content: 'Good day', gratitude: 'Sun' }],
      exercises: [{ id: 'ex-custom', name: 'Sled push', muscleGroup: 'legs', equipment: 'machine_leg', isCustom: true }],
      variations: [
        {
          id: 'v-old',
          split: 'Legs',
          name: 'Legs A',
          isDefault: true,
          position: 0,
          exercises: [
            { exerciseId: 'ex-custom', exerciseName: 'Sled push', muscleGroup: 'legs', equipment: 'machine_leg', sets: 3, warmupSets: 1 },
            { exerciseId: 'squat', exerciseName: 'Squat', muscleGroup: 'legs', equipment: 'barbell', sets: 3, warmupSets: 0 },
          ],
        },
      ],
      workouts: [
        {
          id: 'w-1',
          title: 'Legs',
          dateKey: '2026-12-07',
          variationId: 'v-old',
          totalVolumeKg: 1000,
          workingSetsCount: 2,
          sets: [
            { id: 's-1', sessionId: 'w-1', exerciseId: 'ex-custom', exerciseName: 'Sled push', muscleGroup: 'legs', equipment: 'machine_leg', setNumber: 1, weightKg: 40, reps: 10, isWarmup: false },
            { id: 's-2', sessionId: 'w-1', exerciseId: 'squat', exerciseName: 'Squat', muscleGroup: 'legs', equipment: 'barbell', setNumber: 1, weightKg: 60, reps: 5, isWarmup: false },
          ],
        },
      ],
      calorieLogs: [
        { id: 'log-1', dateKey: '2026-12-07', mealType: 'lunch', name: 'Dal', calories: 300, protein: 18, carbs: 40, fat: 6, foodItemId: 'f-custom' },
      ],
      foods: [
        { id: 'f-custom', name: 'Dal', servingLabel: '1 bowl', category: 'meal', calories: 300, protein: 18, carbs: 40, fat: 6, isCustom: true, isFavorite: true },
        { id: 'starter-rice', name: 'Rice', servingLabel: '1 cup', category: 'grain', calories: 200, protein: 4, carbs: 44, fat: 0, isCustom: false, isFavorite: true },
      ],
      meals: [
        {
          id: 'm-old',
          name: 'Dal bhat',
          createdAt: CREATED,
          items: [
            { foodItemId: 'f-custom', name: 'Dal', quantity: 1, calories: 300, protein: 18, carbs: 40, fat: 6 },
            { foodItemId: 'starter-rice', name: 'Rice', quantity: 2, calories: 200, protein: 4, carbs: 44, fat: 0 },
          ],
        },
      ],
      waterLogs: [{ id: 'water-1', dateKey: '2026-12-07', amountMl: 500 }],
      weightLogs: [{ id: 'wt-1', dateKey: '2026-12-07', weightKg: 70 }],
      reminders: [
        { id: 'r-1', goalId: 'g-old', title: 'Walk', channel: 'goal', timeOfDay: '07:00', daysOfWeek: [], enabled: true, email: false, dateKey: null },
      ],
      tasks: [],
      nutritionTarget: { calories: 2000, protein: 100, carbs: 250, fat: 60, waterMl: 2500 },
      preferences: { gymEnabled: true, nutritionEnabled: true, weightUnit: 'kg', timeZone: 'Asia/Kathmandu' },
    },
  };
}

interface Call {
  method: string;
  args: unknown[];
}

/**
 * Records every call and answers like the server, giving the nth record a method creates the id
 * `method#n`. `refuse` makes chosen calls fail.
 */
function fakeServer(refuse: (method: string, args: unknown[]) => boolean = () => false) {
  const calls: Call[] = [];
  const counts = new Map<string, number>();
  const answer = (method: string, field: string) => async (...args: unknown[]) => {
    if (refuse(method, args)) throw new Error(`${method} refused`);
    calls.push({ method, args });
    const count = (counts.get(method) ?? 0) + 1;
    counts.set(method, count);
    return { [field]: { id: `${method}#${count}` } };
  };
  const client = {
    collections: { create: answer('collections.create', 'collection'), update: answer('collections.update', 'collection') },
    goals: { create: answer('goals.create', 'goal'), update: answer('goals.update', 'goal') },
    checkIns: { upsert: answer('checkIns.upsert', 'checkIn') },
    notes: { save: answer('notes.save', 'note') },
    gym: {
      createExercise: answer('gym.createExercise', 'exercise'),
      createVariation: answer('gym.createVariation', 'variation'),
      createWorkout: answer('gym.createWorkout', 'workout'),
    },
    nutrition: {
      createFood: answer('nutrition.createFood', 'food'),
      createMeal: answer('nutrition.createMeal', 'meal'),
      log: answer('nutrition.log', 'log'),
      logWater: answer('nutrition.logWater', 'waterLog'),
      saveTarget: answer('nutrition.saveTarget', 'target'),
    },
    weight: { save: answer('weight.save', 'weightLog') },
    reminders: { create: answer('reminders.create', 'reminder') },
    tasks: { create: answer('tasks.create', 'task') },
    preferences: { update: answer('preferences.update', 'preferences') },
  } as unknown as ImportClient;
  const bodyOf = (method: string) => calls.find((call) => call.method === method)?.args.at(-1) as Record<string, unknown>;
  return { client, calls, bodyOf };
}

function memoryLedger(): LedgerStore & { saved: ImportLedger | null } {
  const store = {
    saved: null as ImportLedger | null,
    read: async () => store.saved,
    write: async (ledger: ImportLedger) => {
      store.saved = ledger;
    },
  };
  return store;
}

test('replays every record in dependency order and points references at the new ids', async () => {
  const server = fakeServer();
  const result = await importIntoAccount({ snapshot: snapshot(), accountId: 'user-1', client: server.client, ledger: memoryLedger() });

  assert.deepEqual(result.failures, []);
  assert.deepEqual(
    [...new Set(server.calls.map((call) => call.method))],
    [
      'collections.create',
      'goals.create',
      'goals.update',
      'checkIns.upsert',
      'notes.save',
      'gym.createExercise',
      'gym.createVariation',
      'gym.createWorkout',
      'nutrition.createFood',
      'nutrition.createMeal',
      'nutrition.log',
      'nutrition.logWater',
      'weight.save',
      'reminders.create',
      'nutrition.saveTarget',
      'preferences.update',
    ],
  );

  assert.equal(server.bodyOf('goals.create').collectionId, 'collections.create#1');
  // The archived goal is created, then archived under its new id.
  assert.equal(server.calls.find((call) => call.method === 'goals.update')?.args[0], 'goals.create#2');
  assert.equal(server.bodyOf('checkIns.upsert').goalId, 'goals.create#1');
  assert.equal(server.bodyOf('reminders.create').goalId, 'goals.create#1');

  // Custom exercises get new ids; built-in ones keep theirs.
  const variation = server.bodyOf('gym.createVariation') as { exercises: Array<{ exerciseId: string }> };
  assert.deepEqual(variation.exercises.map((entry) => entry.exerciseId), ['gym.createExercise#1', 'squat']);

  const workout = server.bodyOf('gym.createWorkout') as { id: string; variationId: string; sets: Array<{ id: string; exerciseId: string }> };
  assert.equal(workout.id, 'w-1');
  assert.equal(workout.variationId, 'gym.createVariation#1');
  assert.deepEqual(workout.sets.map((set) => [set.id, set.exerciseId]), [['s-1', 'gym.createExercise#1'], ['s-2', 'squat']]);

  // Custom foods get new ids; starter foods keep theirs.
  const meal = server.bodyOf('nutrition.createMeal') as { items: Array<{ foodItemId: string; quantity: number }> };
  assert.deepEqual(meal.items, [{ foodItemId: 'nutrition.createFood#1', quantity: 1 }, { foodItemId: 'starter-rice', quantity: 2 }]);
  assert.equal(server.bodyOf('nutrition.log').foodItemId, 'nutrition.createFood#1');
  assert.equal(server.bodyOf('nutrition.log').id, 'log-1');
  assert.equal(server.bodyOf('nutrition.logWater').id, 'water-1');

  assert.equal('timeZone' in server.bodyOf('preferences.update'), false);
  // The starter favorite has no server record; the app keeps it on the device.
  assert.deepEqual(result.starterFavoriteIds, ['starter-rice']);
  assert.equal(server.calls.filter((call) => call.method === 'nutrition.createFood').length, 1);
  assert.equal(server.calls.filter((call) => call.method === 'notes.save').length, 2);
  assert.equal(result.imported, result.total);
});

test('keeps going past a failed item, reports it, and fails what depended on it with a reason', async () => {
  const server = fakeServer((method, args) => method === 'goals.create' && (args[0] as { title: string }).title === 'Walk');
  const progress: ImportProgress[] = [];
  const result = await importIntoAccount({
    snapshot: snapshot(),
    accountId: 'user-1',
    client: server.client,
    ledger: memoryLedger(),
    onProgress: (step) => progress.push(step),
  });

  assert.deepEqual(
    result.failures.map((failure) => failure.item),
    ['Goal “Walk”', 'Check-in for 2026-12-07'],
  );
  assert.match(result.failures[1].message, /goal wasn’t imported/);
  // A reminder whose goal is missing still arrives, as a general reminder.
  assert.equal(server.bodyOf('reminders.create').goalId, null);
  assert.ok(server.calls.some((call) => call.method === 'preferences.update'));
  assert.deepEqual(progress.at(0), { done: 0, total: result.total });
  assert.deepEqual(progress.at(-1), { done: result.total, total: result.total });
  assert.equal(result.imported, result.total - 2);
});

test('a retry after a failure skips finished work and never creates a record twice', async () => {
  const ledger = memoryLedger();
  let down = true;
  const first = fakeServer((method) => down && method === 'gym.createWorkout');
  const failed = await importIntoAccount({ snapshot: snapshot(), accountId: 'user-1', client: first.client, ledger });
  assert.equal(failed.failures.length, 1);

  down = false;
  const second = fakeServer();
  const retried = await importIntoAccount({ snapshot: snapshot(), accountId: 'user-1', client: second.client, ledger });

  assert.deepEqual(retried.failures, []);
  assert.deepEqual(second.calls.map((call) => call.method), ['gym.createWorkout']);
  assert.equal(retried.alreadyDone, retried.total - 1);
  // The workout still points at the variation and exercise the first run created.
  const workout = second.bodyOf('gym.createWorkout') as { variationId: string; sets: Array<{ exerciseId: string }> };
  assert.equal(workout.variationId, 'gym.createVariation#1');
  assert.equal(workout.sets[0].exerciseId, 'gym.createExercise#1');

  const third = fakeServer();
  const again = await importIntoAccount({ snapshot: snapshot(), accountId: 'user-1', client: third.client, ledger });
  assert.deepEqual(third.calls, []);
  assert.equal(again.alreadyDone, again.total);
});

test('progress made for one account is never reused for another', async () => {
  const ledger = memoryLedger();
  await importIntoAccount({ snapshot: snapshot(), accountId: 'user-1', client: fakeServer().client, ledger });
  const other = fakeServer();
  const result = await importIntoAccount({ snapshot: snapshot(), accountId: 'user-2', client: other.client, ledger });
  assert.equal(result.alreadyDone, 0);
  assert.equal(result.imported, result.total);
});

test('a meal keeps the items it can rebuild and reports the ones it cannot', async () => {
  const data = snapshot();
  data.data.meals[0].items.push({ name: 'Pickle', quantity: 1, calories: 10, protein: 0, carbs: 1, fat: 0 });
  const server = fakeServer();
  const result = await importIntoAccount({ snapshot: data, accountId: 'user-1', client: server.client, ledger: memoryLedger() });
  const meal = server.bodyOf('nutrition.createMeal') as { items: unknown[] };
  assert.equal(meal.items.length, 2);
  assert.deepEqual(result.failures.map((failure) => failure.item), ['Meal “Dal bhat”']);
});

test('tasks keep their ids and take their one-off reminder along, also when tried again', async () => {
  const data = snapshot();
  data.data.tasks = [
    { id: 't-open', weight: 8, category: 'Work', description: 'Ask about fees', title: 'Call the bank', dateKey: '2026-12-09', doneAt: null, createdAt: CREATED, updatedAt: CREATED },
    { id: 't-done', weight: 5, category: 'General', description: null, title: 'Buy a gift', dateKey: '2026-12-07', doneAt: '2026-12-07T11:00:00.000Z', createdAt: CREATED, updatedAt: CREATED },
  ];
  data.data.reminders.push({ ...data.data.reminders[0], id: 'r-task', goalId: 't-open', title: 'Call the bank', timeOfDay: '17:00', dateKey: '2026-12-09' });

  const ledger = memoryLedger();
  const down = fakeServer((method) => method === 'tasks.create');
  const failed = await importIntoAccount({ snapshot: data, accountId: 'user-1', client: down.client, ledger });
  assert.deepEqual(failed.failures.map((failure) => failure.item), ['Task “Call the bank”', 'Task “Buy a gift”']);
  // Only the goal's reminder is a record of its own.
  assert.equal(down.calls.filter((call) => call.method === 'reminders.create').length, 1);

  const up = fakeServer();
  const retried = await importIntoAccount({ snapshot: data, accountId: 'user-1', client: up.client, ledger });
  assert.deepEqual(retried.failures, []);
  assert.deepEqual(up.calls.map((call) => [call.method, ...call.args]), [
    ['tasks.create', { id: 't-open', weight: 8, category: 'Work', description: 'Ask about fees', title: 'Call the bank', dateKey: '2026-12-09', doneAt: null, remindAt: '17:00' }],
    ['tasks.create', { id: 't-done', weight: 5, category: 'General', description: null, title: 'Buy a gift', dateKey: '2026-12-07', doneAt: '2026-12-07T11:00:00.000Z' }],
  ]);
});
