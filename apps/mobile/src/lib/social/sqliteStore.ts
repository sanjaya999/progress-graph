/** `SocialStore` in SQLite, one database per account. */
import type { SocialMessage } from '@progress-graph/core';
import * as FileSystem from 'expo-file-system';
import { deleteDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { safeName } from './secrets';
import type { MetaKey, SocialStore, StoredConversation, StoredPerson } from './store';

const MIGRATIONS = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
   CREATE TABLE conversations (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
   CREATE TABLE people (id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
   CREATE TABLE messages (
     id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL);
   CREATE INDEX messages_by_seq ON messages (conversation_id, seq);
   CREATE TABLE keys (
     conversation_id TEXT NOT NULL, epoch INTEGER NOT NULL, sealed TEXT NOT NULL, PRIMARY KEY (conversation_id, epoch));
   CREATE TABLE outbox (id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL, position INTEGER NOT NULL, sealed TEXT NOT NULL);
   CREATE TABLE files (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, bytes INTEGER NOT NULL, used_at INTEGER NOT NULL);`,
];

const nameOf = (userId: string) => `social-${safeName(userId)}.db`;

async function open(userId: string): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync(nameOf(userId));
  await db.execAsync('PRAGMA journal_mode = WAL');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[version]);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
  return db;
}

/** The database must be closed. Also takes the journal files, which a killed app leaves behind. */
export async function deleteSocialDatabase(userId: string): Promise<void> {
  const name = nameOf(userId);
  await deleteDatabaseAsync(name).catch(() => {});
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    await FileSystem.deleteAsync(`${FileSystem.documentDirectory}SQLite/${name}${suffix}`, { idempotent: true });
  }
}

export interface OpenStore extends SocialStore {
  /** Finishes earlier writes, then refuses new ones. */
  close(): Promise<void>;
}

export async function openSocialStore(userId: string): Promise<OpenStore> {
  const db = await open(userId);
  let writes: Promise<unknown> = Promise.resolve();
  let closed = false;

  /** One at a time, so a transaction holds only its own statements. */
  function write<T>(task: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(new Error('The message store is closed'));
    const run = writes.then(task);
    writes = run.catch(() => {});
    return run;
  }

  const upsert = (table: 'conversations' | 'people', id: string, value: unknown) =>
    db.runAsync(
      `INSERT INTO ${table} (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data`,
      id,
      JSON.stringify(value),
    );

  const parse = <T,>(rows: Array<{ data: string }>): T[] => rows.map((row) => JSON.parse(row.data) as T);

  return {
    async load() {
      const [meta, conversations, people, outgoing] = await Promise.all([
        db.getAllAsync<{ key: MetaKey; value: string }>('SELECT key, value FROM meta'),
        db.getAllAsync<{ data: string }>('SELECT data FROM conversations'),
        db.getAllAsync<{ data: string }>('SELECT data FROM people'),
        db.getAllAsync<{ id: string; conversationId: string; position: number; sealed: string }>(
          'SELECT id, conversation_id AS conversationId, position, sealed FROM outbox ORDER BY position',
        ),
      ]);
      return {
        meta: Object.fromEntries(meta.map(({ key, value }) => [key, value])),
        conversations: parse<StoredConversation>(conversations),
        people: parse<StoredPerson>(people),
        outgoing,
      };
    },
    setMeta: (key, value) =>
      write(async () => {
        await db.runAsync('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
      }),
    putConversation: (row) =>
      write(async () => {
        await upsert('conversations', row.conversation.id, row);
      }),
    removeConversation: (id) =>
      write(() =>
        db.withTransactionAsync(async () => {
          await db.runAsync('DELETE FROM conversations WHERE id = ?', id);
          for (const table of ['messages', 'keys', 'outbox']) await db.runAsync(`DELETE FROM ${table} WHERE conversation_id = ?`, id);
        }),
      ),
    putPeople: (people) =>
      write(() =>
        db.withTransactionAsync(async () => {
          for (const row of people) await upsert('people', row.person.id, row);
        }),
      ),

    putMessages: (conversationId, messages, reset = false) =>
      write(() =>
        db.withTransactionAsync(async () => {
          if (reset) await db.runAsync('DELETE FROM messages WHERE conversation_id = ?', conversationId);
          for (const message of messages) {
            // A page read before a change must not undo the change.
            await db.runAsync(
              `INSERT INTO messages (id, conversation_id, seq, rev, data) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, rev = excluded.rev, data = excluded.data WHERE excluded.rev >= messages.rev`,
              message.id,
              conversationId,
              message.seq,
              message.rev,
              JSON.stringify(message),
            );
          }
        }),
      ),
    messages: async (conversationId, before, limit) =>
      parse<SocialMessage>(
        await db.getAllAsync<{ data: string }>(
          'SELECT data FROM messages WHERE conversation_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
          conversationId,
          before ?? Number.MAX_SAFE_INTEGER,
          limit,
        ),
      ),
    async message(id) {
      const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM messages WHERE id = ?', id);
      return row ? (JSON.parse(row.data) as SocialMessage) : null;
    },

    putKey: (conversationId, epoch, sealed) =>
      write(async () => {
        await db.runAsync('INSERT OR REPLACE INTO keys (conversation_id, epoch, sealed) VALUES (?, ?, ?)', conversationId, epoch, sealed);
      }),
    async key(conversationId, epoch) {
      const row = await db.getFirstAsync<{ sealed: string }>(
        'SELECT sealed FROM keys WHERE conversation_id = ? AND epoch = ?',
        conversationId,
        epoch,
      );
      return row?.sealed ?? null;
    },

    putOutgoing: (row) =>
      write(async () => {
        await db.runAsync(
          'INSERT OR REPLACE INTO outbox (id, conversation_id, position, sealed) VALUES (?, ?, ?, ?)',
          row.id,
          row.conversationId,
          row.position,
          row.sealed,
        );
      }),
    removeOutgoing: (id) =>
      write(async () => {
        await db.runAsync('DELETE FROM outbox WHERE id = ?', id);
      }),

    files: () => db.getAllAsync('SELECT id, name, bytes, used_at AS usedAt FROM files'),
    putFile: (file) =>
      write(async () => {
        await db.runAsync(
          'INSERT OR REPLACE INTO files (id, name, bytes, used_at) VALUES (?, ?, ?, ?)',
          file.id,
          file.name,
          file.bytes,
          file.usedAt,
        );
      }),
    removeFiles: (ids) =>
      write(() =>
        db.withTransactionAsync(async () => {
          for (const id of ids) await db.runAsync('DELETE FROM files WHERE id = ?', id);
        }),
      ),

    async close() {
      closed = true;
      await writes;
      await db.closeAsync();
    },
  };
}
