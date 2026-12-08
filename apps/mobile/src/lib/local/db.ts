/**
 * The offline SQLite database. Reads use the shared connection; every write
 * runs alone, in an exclusive transaction, so a request lands whole or not at
 * all, like the server's batches.
 */
import { openDatabaseAsync } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { MIGRATIONS } from './schema';

export type Db = SQLiteDatabase;

const DATABASE_NAME = 'offline.db';

let opening: Promise<Db> | null = null;
let writes: Promise<unknown> = Promise.resolve();

async function migrate(db: Db): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

async function open(): Promise<Db> {
  const db = await openDatabaseAsync(DATABASE_NAME);
  // Readers on the shared connection see the last commit while a write runs on its own.
  await db.execAsync('PRAGMA journal_mode = WAL');
  await migrate(db);
  return db;
}

export function database(): Promise<Db> {
  opening ??= open().catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

/** Runs `task` in an exclusive transaction after every earlier write has finished. */
export function write<T>(task: (db: Db) => Promise<T>): Promise<T> {
  const run = writes.then(async () => {
    const db = await database();
    let result: T | undefined;
    await db.withExclusiveTransactionAsync(async (transaction) => {
      result = await task(transaction);
    });
    return result as T;
  });
  writes = run.catch(() => undefined);
  return run;
}
