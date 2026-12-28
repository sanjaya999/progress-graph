import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { OFFLINE_SNAPSHOT_FORMAT, OFFLINE_SNAPSHOT_VERSION } from '../local/snapshot.ts';
import type { OfflineSnapshot } from '../local/snapshot.ts';
import { parseProfile, parseSnapshot, toRecords } from '../local/snapshotFile.ts';

const AT = '2026-12-08T10:00:00.000Z';

/** A backup as `exportSnapshot` writes it: one record of every kind. */
function backup(): OfflineSnapshot {
  return {
    format: OFFLINE_SNAPSHOT_FORMAT,
    version: OFFLINE_SNAPSHOT_VERSION,
    exportedAt: AT,
    profile: { id: 'p1', name: 'Asha', createdAt: AT, timeZone: 'Asia/Kathmandu' },
    data: {
      goals: [{
        id: 'g1', collectionId: 'c1', title: 'Read', category: 'Mind', description: null, cadence: 'daily',
        weight: 5, sortOrder: 0, createdAt: AT, archivedAt: null,
      }],
      checkIns: [{
        id: 'k1', goalId: 'g1', periodKey: '2026-12-08', status: 'done', note: null, createdAt: AT, updatedAt: AT,
      }],
      notes: [{ id: 'n1', dateKey: '2026-12-08', content: 'Good day', gratitude: null, updatedAt: AT } as OfflineSnapshot['data']['notes'][number]],
      collections: [{
        id: 'c1', name: 'Sprint', description: null, color: '#111111', startDate: '2026-12-01', targetDate: '2026-12-31',
        createdAt: AT, archivedAt: null,
      }],
      exercises: [{
        id: 'e1', name: 'Hack squat', muscleGroup: 'legs', equipment: 'machine_leg', notes: null, isCustom: true,
        createdAt: AT,
      } as OfflineSnapshot['data']['exercises'][number]],
      workouts: [{
        id: 'w1', title: 'Legs', dateKey: '2026-12-08', durationMin: 50, notes: null, variationId: 'v1', createdAt: AT,
        sets: [{
          id: 's1', sessionId: 'w1', exerciseId: 'e1', exerciseName: 'Hack squat', muscleGroup: 'legs',
          equipment: 'machine_leg', setNumber: 1, weightKg: 100, reps: 8, rpe: 8.5, isWarmup: false, createdAt: AT,
        }],
        totalVolumeKg: 800,
        workingSetsCount: 1,
      }],
      variations: [{
        id: 'v1', split: 'Legs', name: 'Legs A', isDefault: true, position: 0, createdAt: AT, updatedAt: AT,
        exercises: [{
          exerciseId: 'e1', exerciseName: 'Hack squat', muscleGroup: 'legs', equipment: 'machine_leg', sets: 3,
          warmupSets: 1,
        }],
      }],
      calorieLogs: [
        {
          id: 'l1', dateKey: '2026-12-08', mealType: 'lunch', name: 'Rice', foodItemId: 'f1', servingLabel: '1 cup',
          calories: 200, protein: 4, carbs: 44, fat: 0.5, createdAt: AT,
        } as OfflineSnapshot['data']['calorieLogs'][number],
        {
          id: 'l2', dateKey: '2026-12-08', mealType: 'snack', name: 'Apple', calories: 95, protein: 0.5, carbs: 25,
          fat: 0.3, createdAt: AT,
        } as OfflineSnapshot['data']['calorieLogs'][number],
      ],
      foods: [{
        id: 'f1', name: 'Rice', servingLabel: '1 cup', category: 'Grains', calories: 200, protein: 4, carbs: 44,
        fat: 0.5, isCustom: true, isFavorite: true, createdAt: AT,
      } as OfflineSnapshot['data']['foods'][number]],
      meals: [{
        id: 'm1', name: 'Lunch', createdAt: AT,
        items: [{ foodItemId: 'f1', name: 'Rice', servingLabel: '1 cup', quantity: 2, calories: 200, protein: 4, carbs: 44, fat: 0.5 }],
      }],
      waterLogs: [{ id: 'wl1', dateKey: '2026-12-08', amountMl: 250, createdAt: AT } as OfflineSnapshot['data']['waterLogs'][number]],
      weightLogs: [{ id: 'wt1', dateKey: '2026-12-08', weightKg: 72.4, createdAt: AT }],
      reminders: [{
        id: 'r1', goalId: 'g1', title: 'Read', message: null, channel: 'goal', timeOfDay: '21:00', daysOfWeek: [],
        enabled: true, lastDismissedDate: null, email: false, dateKey: null, lastEmailedAt: null, createdAt: AT,
      }],
      tasks: [{ id: 't1', weight: 8, category: 'Work', description: 'Ask about fees', title: 'Call the bank', dateKey: '2026-12-09', doneAt: null, createdAt: AT, updatedAt: AT }],
      nutritionTarget: { calories: 2200, protein: 160, carbs: 220, fat: 70, waterMl: 3000, updatedAt: AT } as OfflineSnapshot['data']['nutritionTarget'],
      preferences: {
        gymEnabled: true, nutritionEnabled: true, weightUnit: 'kg', timeZone: 'Asia/Kathmandu', documentsEnabled: false,
        workoutSchedule: [
          { label: 'Rest', isRest: true }, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' },
          { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' },
        ],
      },
    },
  };
}

/** The file as a user picks it: text parsed back into JSON. */
const asFile = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function damage(edit: (snapshot: OfflineSnapshot) => void): unknown {
  const snapshot = backup();
  edit(snapshot);
  return asFile(snapshot);
}

describe('offline backup file', () => {
  test('a written backup parses back unchanged', () => {
    assert.deepEqual(parseSnapshot(asFile(backup())), backup());
  });

  test('turns a parsed backup into table rows and back without loss', () => {
    const source = backup();
    const records = toRecords(parseSnapshot(asFile(source)));
    assert.deepEqual(records.goals, source.data.goals);
    assert.deepEqual(records.calorieLogs, source.data.calorieLogs);
    assert.deepEqual(records.reminders, source.data.reminders);
    assert.deepEqual(records.tasks, source.data.tasks);
    assert.deepEqual(records.target, source.data.nutritionTarget);
    assert.deepEqual(records.preferences, source.data.preferences);
    const { isCustom, ...food } = source.data.foods[0];
    assert.equal(isCustom, true);
    assert.deepEqual(records.foods, [food]);
    assert.deepEqual(records.exercises.map((exercise) => 'isCustom' in exercise), [false]);

    const [workout] = source.data.workouts;
    const { sets, totalVolumeKg, workingSetsCount, ...session } = workout;
    assert.deepEqual(records.sessions, [session]);
    assert.deepEqual(records.sets, sets);
    assert.deepEqual([totalVolumeKg, workingSetsCount], [800, 1]);
  });

  test('drops fields it does not know', () => {
    const file = asFile(backup()) as { data: { goals: Array<Record<string, unknown>> } };
    file.data.goals[0].userId = 'someone';
    assert.equal('userId' in parseSnapshot(file).data.goals[0], false);
  });

  test('opens old tasks with defaults and refuses invalid details', () => {
    const file = damage(({ data }) => {
      const row = data.tasks[0] as Partial<typeof data.tasks[number]>;
      delete row.weight;
      delete row.category;
      delete row.description;
    });
    assert.deepEqual(toRecords(parseSnapshot(file)).tasks[0], {
      ...backup().data.tasks[0], weight: 5, category: 'General', description: null,
    });
    for (const bad of [{ weight: 11 }, { category: '' }, { description: 'x'.repeat(2001) }]) {
      assert.throws(() => parseSnapshot(damage(({ data }) => Object.assign(data.tasks[0], bad))));
    }
  });

  test('opens a file from before tasks', () => {
    const file = damage((snapshot) => { delete (snapshot.data as Partial<OfflineSnapshot['data']>).tasks; });
    const opened = parseSnapshot(file);
    assert.deepEqual(opened.data.tasks, []);
    assert.deepEqual(toRecords(opened).tasks, []);
    assert.deepEqual(opened.data.goals, backup().data.goals);
  });

  test('refuses a file that is not a backup', () => {
    for (const input of [null, 'text', [], { format: 'something-else', version: 1 }]) {
      assert.throws(() => parseSnapshot(input), { message: 'This file is not a Progress Graph offline backup.' });
    }
  });

  test('refuses a backup from a newer app', () => {
    const file = { ...(asFile(backup()) as object), version: OFFLINE_SNAPSHOT_VERSION + 1 };
    assert.throws(() => parseSnapshot(file), /newer version of Progress Graph/);
  });

  test('names the field that is wrong', () => {
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { (snapshot.data.goals[0] as { weight: unknown }).weight = 11; })),
      /\(data\.goals\[0\]\.weight: /,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { delete (snapshot.data as Partial<OfflineSnapshot['data']>).reminders; })),
      /\(data\.reminders: /,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.checkIns[0].periodKey = 'yesterday'; })),
      /data\.checkIns\[0\]\.periodKey: Expected a day, ISO week or month key/,
    );
  });

  test('refuses broken links and duplicates', () => {
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.checkIns[0].goalId = 'gone'; })),
      /data\.checkIns\[0\]\.goalId: points to a record that is not in the backup/,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.goals[0].collectionId = 'gone'; })),
      /data\.goals\[0\]\.collectionId/,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.workouts[0].variationId = 'gone'; })),
      /data\.workouts\[0\]\.variationId/,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.weightLogs.push({ ...snapshot.data.weightLogs[0], id: 'wt2' }); })),
      /data\.weightLogs\[1\]: another record has the same date/,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.tasks.push(snapshot.data.tasks[0]); })),
      /data\.tasks\[1\]: another record has the same id/,
    );
    assert.throws(
      () => parseSnapshot(damage((snapshot) => { snapshot.data.workouts[0].sets[0].sessionId = 'w9'; })),
      /a set names another workout/,
    );
  });

  test('reads a stored profile, or null when it is unusable', () => {
    const profile = backup().profile;
    assert.deepEqual(parseProfile(asFile(profile)), profile);
    assert.equal(parseProfile({ ...profile, name: '   ' }), null);
    assert.equal(parseProfile('nope'), null);
  });
});
