import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/notes/route';
import { signSession } from '@/lib/auth';
import { createTestDatabase } from './support/test-db';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db', () => ({ getDb: () => state.db }));

let token: string;

beforeAll(async () => {
  vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
  const database = await createTestDatabase();
  state.db = database.db;
  await database.client.query(`insert into users (id, email, name) values ('user-a', 'a@example.com', 'A')`);
  token = await signSession('user-a');
}, 60_000);

afterAll(() => {
  vi.unstubAllEnvs();
});

const save = async (body: unknown) => POST(new Request('https://progress.example/api/notes', {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
}));

async function read(dateKey: string) {
  const response = await GET(new Request(`https://progress.example/api/notes?dateKey=${dateKey}`, {
    headers: { authorization: `Bearer ${token}` },
  }));
  return ((await response.json()) as { note: { content: string; gratitude: string | null } | null }).note;
}

describe('daily notes', () => {
  it('keeps reflection and gratitude as separate entries for the same day', async () => {
    expect((await save({ dateKey: '2026-12-05', content: 'Shipped the fix' })).status).toBe(200);
    expect((await save({ dateKey: '2026-12-05', gratitude: 'My sister' })).status).toBe(200);
    expect(await read('2026-12-05')).toMatchObject({ content: 'Shipped the fix', gratitude: 'My sister' });

    await save({ dateKey: '2026-12-05', content: 'Shipped the fix, then rested' });
    expect(await read('2026-12-05')).toMatchObject({ content: 'Shipped the fix, then rested', gratitude: 'My sister' });
  });

  it('starts a day from gratitude alone, and still accepts the old reflection-only body', async () => {
    await save({ dateKey: '2026-12-06', gratitude: 'Sunshine' });
    expect(await read('2026-12-06')).toMatchObject({ content: '', gratitude: 'Sunshine' });
  });

  it('refuses a body with neither entry', async () => {
    expect((await save({ dateKey: '2026-12-07' })).status).toBe(400);
  });
});
