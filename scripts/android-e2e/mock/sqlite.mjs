// `expo-sqlite` on Node's own SQLite, in memory: just what the offline store calls.
import { DatabaseSync } from 'node:sqlite';

const flat = (params) => (Array.isArray(params[0]) ? params[0] : params);

export async function openDatabaseAsync() {
  const db = new DatabaseSync(':memory:');
  const transaction = async (task) => {
    db.exec('BEGIN');
    try {
      await task(api);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const api = {
    execAsync: async (sql) => db.exec(sql),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...flat(params)) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...flat(params)),
    runAsync: async (sql, ...params) => db.prepare(sql).run(...flat(params)),
    prepareAsync: async (sql) => {
      const statement = db.prepare(sql);
      return { executeAsync: async (...params) => statement.run(...flat(params)), finalizeAsync: async () => {} };
    },
    withTransactionAsync: (task) => transaction(task),
    withExclusiveTransactionAsync: transaction,
  };
  return api;
}
