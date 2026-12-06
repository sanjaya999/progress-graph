import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compactResult } from '@/lib/assistant/compact';
import { buildRequestBody, nextWindowStart } from '@/lib/assistant/request';
import { decryptSecret, encryptSecret, keyHint } from '@/lib/assistant/secret';
import { PORTABLE_TOOLS_JSON, TOOLS_JSON } from '@/lib/assistant/tools';
import { assertResolvesPublic, normalizeBaseUrl, UnsafeUrlError } from '@/lib/assistant/url-guard';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('normalizeBaseUrl', () => {
  it('accepts public https endpoints and trims trailing slashes', () => {
    expect(normalizeBaseUrl('https://api.openai.com/v1/', { allowHttp: false })).toBe('https://api.openai.com/v1');
    expect(normalizeBaseUrl(' https://generativelanguage.googleapis.com/v1beta/openai ', { allowHttp: false }))
      .toBe('https://generativelanguage.googleapis.com/v1beta/openai');
    expect(normalizeBaseUrl('https://8.8.8.8/v1', { allowHttp: false })).toBe('https://8.8.8.8/v1');
    expect(normalizeBaseUrl('http://api.example.com/v1', { allowHttp: true })).toBe('http://api.example.com/v1');
  });

  it.each([
    'http://api.openai.com/v1', 'ftp://example.com', 'not a url', 'https://user:pass@api.example.com',
    'https://api.example.com/v1?key=1', 'https://localhost:11434/v1', 'https://ollama.local/v1', 'https://meta.internal',
    'https://intranet/v1', 'https://127.0.0.1/v1', 'https://0x7f.1/v1', 'https://2130706433/v1', 'https://10.1.2.3',
    'https://172.20.0.1', 'https://192.168.1.10', 'https://169.254.169.254/latest', 'https://100.64.0.1', 'https://0.0.0.0',
    'https://[::1]/v1', 'https://[::]/', 'https://[fd00::1]/', 'https://[fe80::1]/', 'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:a9fe:a9fe]/', 'https://[ff02::1]/',
  ])('refuses %s in production', (url) => {
    expect(() => normalizeBaseUrl(url, { allowHttp: false })).toThrow(UnsafeUrlError);
  });
});

describe('assertResolvesPublic', () => {
  const answers = (...addresses: string[]) => async () => addresses.map((address) => ({ address }));

  it('accepts a host whose every address is public', async () => {
    await expect(assertResolvesPublic('https://api.example.com/v1', answers('8.8.8.8', '2606:4700::1111'))).resolves.toBeUndefined();
  });

  it.each([
    ['loopback', ['127.0.0.1']],
    ['cloud metadata', ['169.254.169.254']],
    ['one private among public', ['8.8.8.8', '10.0.0.5']],
    ['IPv6 unique local', ['fd12::1']],
    ['no answers', []],
  ])('refuses a public-looking name that resolves to %s', async (_label, addresses) => {
    await expect(assertResolvesPublic('https://api.example.com/v1', answers(...addresses))).rejects.toThrow(UnsafeUrlError);
  });

  it('refuses a host that does not resolve', async () => {
    const missing = async () => { throw new Error('ENOTFOUND'); };
    await expect(assertResolvesPublic('https://nope.example/v1', missing)).rejects.toThrow('Could not find that host');
  });
});

describe('Gemini tool schemas', () => {
  it('keep every tool but drop the keywords Gemini rejects', () => {
    const keys = new Set<string>();
    const nullBranches: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node !== 'object' || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        keys.add(key === 'format' ? `format:${String(value)}` : key);
        if (key === 'type' && value === 'null') nullBranches.push(node);
        walk(value);
      }
    };
    const portable = JSON.parse(PORTABLE_TOOLS_JSON) as { function: { name: string } }[];
    walk(portable);
    expect(portable.map((tool) => tool.function.name))
      .toEqual((JSON.parse(TOOLS_JSON) as { function: { name: string } }[]).map((tool) => tool.function.name));
    for (const banned of ['additionalProperties', 'multipleOf', 'exclusiveMinimum', 'format:date']) expect(keys).not.toContain(banned);
    expect(nullBranches).toEqual([]);
    expect(keys).toContain('nullable');
  });
});

describe('API key encryption', () => {
  it('round-trips, binds the ciphertext to its user, and detects tampering or a rotated secret', () => {
    vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
    const sealed = encryptSecret('sk-test-1234abcd', 'user-a');
    expect(sealed).not.toContain('sk-test');
    expect(encryptSecret('sk-test-1234abcd', 'user-a')).not.toBe(sealed);
    expect(decryptSecret(sealed, 'user-a')).toBe('sk-test-1234abcd');
    expect(decryptSecret(sealed, 'user-b')).toBeNull();
    const [version, iv, data, tag] = sealed.split(':');
    expect(decryptSecret([version, iv, `${data.slice(0, -2)}AA`, tag].join(':'), 'user-a')).toBeNull();
    vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
    expect(decryptSecret(sealed, 'user-a')).toBeNull();
    expect(keyHint('sk-test-1234abcd')).toBe('…abcd');
  });
});

describe('compactResult', () => {
  it('drops bookkeeping and nulls, sorts keys and rounds numbers deterministically', () => {
    const a = compactResult({ goal: { userId: 'u', title: 'Run', id: 'g', archivedAt: null, sortOrder: 2, rate: 66.66666, createdAt: 'x' } });
    const b = compactResult({ goal: { rate: 66.66666, id: 'g', title: 'Run', createdAt: 'y', userId: 'v' } });
    expect(a).toBe('{"goal":{"id":"g","rate":66.67,"title":"Run"}}');
    expect(b).toBe(a);
  });

  it('trims the longest arrays to fit and says so', () => {
    const text = compactResult({ total: 500, items: Array.from({ length: 500 }, (_, index) => ({ index })) }, 400);
    expect(text.length).toBeLessThanOrEqual(400);
    const parsed = JSON.parse(text);
    expect(parsed.total).toBe(500);
    expect(parsed.note).toMatch(/omitted/);
    expect(parsed.items[0]).toEqual({ index: 0 });
  });
});

describe('request building', () => {
  const messages = [{ wire: '{"role":"user","content":"hi"}' }];
  const input = { model: 'm', conversationId: 'conv-1', systemWire: '{"role":"system","content":"s"}', toolsJson: '[]', messages };

  it('sends prompt_cache_key to OpenAI only', () => {
    expect(JSON.parse(buildRequestBody({ ...input, baseUrl: 'https://api.openai.com/v1' })).prompt_cache_key).toBe('conv-1');
    for (const baseUrl of ['https://openrouter.ai/api/v1', 'https://api.groq.com/openai/v1', 'https://api.deepseek.com/v1']) {
      expect(JSON.parse(buildRequestBody({ ...input, baseUrl }))).not.toHaveProperty('prompt_cache_key');
    }
  });

  it('replays stored wire text byte for byte', () => {
    const odd = { wire: '{"content":"key order kept","role":"user"}' };
    expect(buildRequestBody({ ...input, baseUrl: 'https://x.example', messages: [odd] }))
      .toContain('"messages":[{"role":"system","content":"s"},{"content":"key order kept","role":"user"}]');
  });

  it('moves the window start rarely, in large steps, and only to a user message', () => {
    const row = (seq: number, role: 'user' | 'assistant' | 'tool', size: number) => ({ seq, role, wire: 'x'.repeat(size) });
    const history = [row(0, 'user', 10), row(1, 'assistant', 30), row(2, 'tool', 30), row(3, 'assistant', 10),
      row(4, 'user', 10), row(5, 'assistant', 10), row(6, 'user', 10), row(7, 'assistant', 10)];

    expect(nextWindowStart(history, 0, { budget: 200 })).toBe(0);
    expect(nextWindowStart(history, 0, { budget: 100 })).toBe(4);
    expect(nextWindowStart(history, 4, { budget: 100 })).toBe(4);
    expect(nextWindowStart(history, 0, { budget: 60 })).toBe(6);
    expect(nextWindowStart(history, 0, { budget: 5 })).toBe(6);
    expect(nextWindowStart(history, 0, { budget: 100, fixed: 50 })).toBe(6);
  });
});
