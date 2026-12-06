import { randomBytes } from 'node:crypto';
import type { AssistantStreamEvent } from '@progress-graph/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as resolveRoute } from '@/app/api/assistant/conversations/[id]/actions/route';
import { POST as sendRoute } from '@/app/api/assistant/conversations/[id]/messages/route';
import { GET as conversationRoute } from '@/app/api/assistant/conversations/[id]/route';
import { POST as createConversation } from '@/app/api/assistant/conversations/route';
import { GET as getSettings, PUT as putSettings } from '@/app/api/assistant/settings/route';
import { POST as testConnection } from '@/app/api/assistant/settings/test/route';
import { signSession } from '@/lib/auth';
import { startFakeProvider } from './support/fake-provider';
import type { FakeProvider } from './support/fake-provider';
import { createTestDatabase } from './support/test-db';
import type { TestDatabase } from './support/test-db';

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db', () => ({ getDb: () => state.db }));
// The fake provider listens on loopback, which the SSRF guard (tested on its own) refuses.
vi.mock('@/lib/assistant/url-guard', () => ({
  UnsafeUrlError: class extends Error {},
  normalizeBaseUrl: (input: string) => input.trim().replace(/\/+$/, ''),
  assertResolvesPublic: async () => {},
}));

let database: TestDatabase;
let provider: FakeProvider;
let token: string;

beforeAll(async () => {
  vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://progress.example');
  database = await createTestDatabase();
  state.db = database.db;
  await database.client.query(`insert into users (id, email, name) values ('user-a', 'a@example.com', 'A')`);
  token = await signSession('user-a');
  provider = await startFakeProvider();
}, 60_000);

afterAll(async () => {
  await provider.close();
  vi.unstubAllEnvs();
});

function call(method: string, body?: unknown) {
  return new Request('https://progress.example/api/assistant', {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function events(response: Response) {
  expect(response.headers.get('content-type')).toContain('application/x-ndjson');
  return (await response.text()).trim().split('\n').map((line) => JSON.parse(line) as AssistantStreamEvent);
}

describe('assistant HTTP routes', () => {
  it('saves settings without exposing the key, then streams a turn and applies a confirmed change', async () => {
    const saved = await putSettings(call('PUT', { baseUrl: provider.baseUrl, model: 'test-model', apiKey: 'sk-live-secret-9z8y' }));
    expect(saved.status).toBe(200);
    const text = await saved.text();
    expect(text).not.toContain('sk-live-secret');
    expect(JSON.parse(text).settings).toMatchObject({ configured: true, hasKey: true, keyHint: '…9z8y', model: 'test-model' });
    const { rows: [stored] } = await database.client.query<{ api_key_ciphertext: string }>('select api_key_ciphertext from assistant_settings');
    expect(stored.api_key_ciphertext).not.toContain('sk-live');

    const test = await (await testConnection(call('POST', { baseUrl: provider.baseUrl }))).json();
    expect(test).toEqual({ ok: true, models: ['model-a', 'model-b'] });

    const { conversation } = await (await createConversation(call('POST'))).json();
    const params = { params: Promise.resolve({ id: conversation.id }) };
    provider.reply({ toolCalls: [{ name: 'log_water', arguments: { dateKey: '2026-12-05', amountMl: 750 }, id: 'call_w' }] });
    const sent = await events(await sendRoute(call('POST', { text: 'Log 750 ml', context: { dateKey: '2026-12-05', time: '09:00', utcOffsetMinutes: 0 } }), params));
    expect(sent.map((event) => event.type)).toEqual(['user', 'message', 'actions', 'done']);
    expect(JSON.parse(provider.bodies[0]).messages[1].content).toContain('Log 750 ml');

    const detail = await (await conversationRoute(call('GET'), params)).json();
    expect(detail.conversation.title).toBe('Log 750 ml');
    expect(detail.pendingActions).toEqual([expect.objectContaining({ toolCallId: 'call_w', summary: 'Log 750 ml of water on 2026-12-05' })]);

    provider.reply({ text: 'Logged 750 ml.' });
    const resolved = await events(await resolveRoute(call('POST', { decisions: [{ toolCallId: 'call_w', decision: 'confirm' }] }), params));
    expect(resolved.at(-2)).toMatchObject({ type: 'message', message: { text: 'Logged 750 ml.' } });
    const { rows } = await database.client.query<{ amount_ml: number }>('select amount_ml from water_logs');
    expect(rows).toEqual([{ amount_ml: 750 }]);

    const usage = (await (await getSettings(call('GET'))).json()).settings.usage;
    expect(usage).toEqual({ promptTokens: 2400, completionTokens: 40, cachedTokens: 2048, cacheHitRate: 2048 / 2400 });
  });
});
