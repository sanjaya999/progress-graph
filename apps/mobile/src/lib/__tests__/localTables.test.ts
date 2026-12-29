import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';

import { MIGRATIONS } from '../local/schema.ts';
import {
  TABLES,
  calorieLogs,
  fromRow,
  insertSql,
  reminders,
  toParams,
  updateSql,
  upsertSql,
  weightLogs,
} from '../local/tables.ts';
import type { Kind, ReminderRecord } from '../local/tables.ts';

const SQL_TYPE: Record<Kind, string> = { text: 'TEXT', json: 'TEXT', int: 'INTEGER', bool: 'INTEGER', real: 'REAL' };

/** Column name → declared type for every table, after applying every migration in order. */
function migratedSchema(): Map<string, Map<string, string>> {
  const schema = new Map<string, Map<string, string>>();
  const sql = MIGRATIONS.join('\n');
  for (const [, table, body] of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([^;]*)\);/g)) {
    const columns = new Map<string, string>();
    for (const [, column, type] of body.matchAll(/"(\w+)" (TEXT|INTEGER|REAL)/g)) columns.set(column, type);
    schema.set(table, columns);
  }
  for (const [, table, column, type] of sql.matchAll(/ALTER TABLE (\w+) ADD COLUMN "(\w+)" (TEXT|INTEGER|REAL)/g)) {
    schema.get(table)?.set(column, type);
  }
  for (const [, table] of sql.matchAll(/DROP TABLE (\w+)/g)) schema.delete(table);
  return schema;
}

describe('local tables', () => {
  test('every table descriptor matches the migrated schema', () => {
    const schema = migratedSchema();
    assert.deepEqual([...schema.keys()].sort(), TABLES.map((table) => table.name).sort());
    for (const table of TABLES) {
      const expected = Object.entries(table.columns).map(([column, kind]) => [column, SQL_TYPE[kind]]);
      assert.deepEqual([...schema.get(table.name)!.entries()].sort(), expected.sort(), table.name);
    }
  });

  test('tasks of an older app become one-day goals', () => {
    const db = new DatabaseSync(':memory:');
    for (const step of MIGRATIONS.slice(0, -1)) db.exec(step);
    db.exec(`INSERT INTO tasks VALUES
      ('t1', 'Call the bank', '2026-12-09', NULL, '2026-12-01T08:00:00.000Z', '2026-12-01T08:00:00.000Z'),
      ('t2', 'Buy a gift', '2026-12-07', '2026-12-07T11:00:00.000Z', '2026-12-01T08:00:00.000Z', '2026-12-07T11:00:00.000Z')`);
    db.exec(MIGRATIONS[MIGRATIONS.length - 1]);
    const goals = db.prepare('SELECT id, title, cadence, weight, "onDate", "createdAt", "archivedAt" FROM goals ORDER BY id').all();
    assert.deepEqual(goals.map((row) => Object.values(row)), [
      ['t1', 'Call the bank', 'daily', 5, '2026-12-09', '2026-12-09T12:00:00.000Z', '2026-12-09T12:00:00.000Z'],
      ['t2', 'Buy a gift', 'daily', 5, '2026-12-07', '2026-12-07T12:00:00.000Z', '2026-12-07T12:00:00.000Z'],
    ]);
    const ticks = db.prepare('SELECT "goalId", "periodKey", status, "createdAt" FROM check_ins').all();
    assert.deepEqual(ticks.map((row) => Object.values(row)), [['t2', '2026-12-07', 'done', '2026-12-07T11:00:00.000Z']]);
    db.close();
  });

  test('round-trips booleans, JSON and nulls', () => {
    const reminder: ReminderRecord = {
      id: 'r1',
      goalId: null,
      title: 'Drink water',
      message: null,
      channel: 'water',
      timeOfDay: '09:30',
      daysOfWeek: [1, 3, 5],
      enabled: true,
      lastDismissedDate: null,
      email: false,
      dateKey: null,
      lastEmailedAt: null,
      createdAt: '2026-12-08T10:00:00.000Z',
    };
    const params = toParams(reminders, reminder);
    assert.deepEqual(params, ['r1', null, 'Drink water', null, 'water', '09:30', '[1,3,5]', 1, null, 0, null, null, reminder.createdAt]);
    const row = Object.fromEntries(Object.keys(reminders.columns).map((column, index) => [column, params[index]]));
    assert.deepEqual(fromRow(reminders, row), reminder);
  });

  test('leaves out optional fields stored as NULL', () => {
    const row = {
      id: 'c1', dateKey: '2026-12-08', mealType: 'lunch', name: 'Rice', foodItemId: null, servingLabel: null,
      calories: 200, protein: 4, carbs: 44, fat: 0.5, createdAt: '2026-12-08T10:00:00.000Z',
    };
    const log = fromRow(calorieLogs, row);
    assert.equal('foodItemId' in log, false);
    assert.equal('servingLabel' in log, false);
    assert.equal(log.calories, 200);
  });

  test('builds SQL over every column', () => {
    assert.equal(
      insertSql(weightLogs, 'IGNORE'),
      'INSERT OR IGNORE INTO weight_logs ("id", "dateKey", "weightKg", "createdAt") VALUES (?, ?, ?, ?)',
    );
    assert.equal(
      upsertSql(weightLogs, ['dateKey'], ['weightKg']),
      'INSERT INTO weight_logs ("id", "dateKey", "weightKg", "createdAt") VALUES (?, ?, ?, ?) '
        + 'ON CONFLICT ("dateKey") DO UPDATE SET "weightKg" = excluded."weightKg"',
    );
    assert.equal(updateSql(weightLogs, ['weightKg']), 'UPDATE weight_logs SET "weightKg" = ? WHERE "id" = ?');
  });
});
