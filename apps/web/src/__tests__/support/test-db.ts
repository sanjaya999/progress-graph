import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '@/db/schema';

/**
 * An in-process Postgres shaped like production: every table that predates the
 * assistant is created from the Drizzle schema, then the checked-in assistant
 * migration is applied on top, exactly as it would run against Neon.
 */
export async function createTestDatabase() {
  const client = new PGlite();
  const existing = Object.fromEntries(Object.entries(schema).filter(([name]) => !name.startsWith('assistant')));
  for (const statement of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(existing))) {
    await client.exec(statement);
  }
  await client.exec(readFileSync(new URL('../../db/migrations/0003_ai_assistant.sql', import.meta.url), 'utf8'));
  return { client, db: drizzle(client, { schema }) };
}

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;
