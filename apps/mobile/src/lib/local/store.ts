/** Reads and writes of whole records, over any table in `tables.ts`. */
import type { Db } from './db';
import { columnsOf, fromRow, insertSql, toParams, updateSql, upsertSql } from './tables';
import type { BindValue, Row, Table } from './tables';

/** `clause` follows `SELECT * FROM table`: WHERE, ORDER BY and LIMIT. */
export async function list<T>(db: Db, table: Table<T>, clause = '', ...params: BindValue[]): Promise<T[]> {
  const rows = await db.getAllAsync<Row>(`SELECT * FROM ${table.name} ${clause}`, params);
  return rows.map((row) => fromRow(table, row));
}

export async function first<T>(db: Db, table: Table<T>, clause = '', ...params: BindValue[]): Promise<T | null> {
  const row = await db.getFirstAsync<Row>(`SELECT * FROM ${table.name} ${clause} LIMIT 1`, params);
  return row ? fromRow(table, row) : null;
}

export function byId<T extends { id: string }>(db: Db, table: Table<T>, id: string): Promise<T | null> {
  return first(db, table, 'WHERE id = ?', id);
}

/** False when `conflict` is IGNORE and the row already existed. */
export async function insert<T>(db: Db, table: Table<T>, record: T, conflict?: 'IGNORE' | 'REPLACE'): Promise<boolean> {
  const { changes } = await db.runAsync(insertSql(table, conflict), toParams(table, record));
  return changes > 0;
}

export async function insertAll<T>(db: Db, table: Table<T>, records: readonly T[]): Promise<void> {
  const statement = await db.prepareAsync(insertSql(table));
  try {
    for (const record of records) await statement.executeAsync(toParams(table, record));
  } finally {
    await statement.finalizeAsync();
  }
}

/** Inserts, or on a clash over `target` overwrites only `overwrite`. */
export async function upsert<T>(
  db: Db,
  table: Table<T>,
  record: T,
  target: ReadonlyArray<keyof T & string>,
  overwrite: ReadonlyArray<keyof T & string>,
): Promise<void> {
  await db.runAsync(upsertSql(table, target, overwrite), toParams(table, record));
}

/** Applies the defined fields of `changes`; null when no row has `id`. */
export async function update<T extends { id: string }>(
  db: Db,
  table: Table<T>,
  id: string,
  changes: Partial<T>,
): Promise<T | null> {
  const keys = columnsOf(table).filter((key) => key !== 'id' && changes[key] !== undefined);
  if (keys.length) {
    const { changes: updated } = await db.runAsync(updateSql(table, keys), [...toParams(table, changes, keys), id]);
    if (!updated) return null;
  }
  return byId(db, table, id);
}

/** The number of rows deleted. */
export async function remove(db: Db, table: { readonly name: string }, clause: string, ...params: BindValue[]): Promise<number> {
  const { changes } = await db.runAsync(`DELETE FROM ${table.name} ${clause}`, params);
  return changes;
}

export async function removeById(db: Db, table: { readonly name: string }, id: string): Promise<boolean> {
  return (await remove(db, table, 'WHERE id = ?', id)) > 0;
}

/** Replaces the only row of a single-row table. */
export async function replaceSingle<T>(db: Db, table: Table<T>, record: T): Promise<void> {
  await remove(db, table, '');
  await insert(db, table, record);
}

/** Whether `error` is SQLite refusing a duplicate primary key or unique index entry. */
export function isUniqueViolation(error: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String(error instanceof Error ? error.message : error));
}

/** `(?, ?, ?)` for an IN list. */
export function placeholders(count: number): string {
  return `(${Array.from({ length: count }, () => '?').join(', ')})`;
}
