import { randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword, requireAuth, signingKey, signSession, verifyPassword, verifySession } from '@/lib/auth';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('passwords', () => {
  it('salts each hash and verifies only the matching password', async () => {
    const password = 'test password with spaces';
    const [first, second] = await Promise.all([hashPassword(password), hashPassword(password)]);
    expect(first).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(second).not.toBe(first);
    await expect(verifyPassword(password, first)).resolves.toBe(true);
    await expect(verifyPassword('different password', first)).resolves.toBe(false);
    await expect(verifyPassword(password, null)).resolves.toBe(false);
  });
});

describe('sessions', () => {
  function configureKey() {
    vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
  }

  it('validates signed tokens and rejects tampering and expiry', async () => {
    configureKey();
    const token = await signSession('user-a');
    await expect(verifySession(token)).resolves.toEqual({ userId: 'user-a' });
    const [header, payload, signature] = token.split('.');
    const tampered = [header, payload, (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1)].join('.');
    await expect(verifySession(tampered)).rejects.toMatchObject({ status: 401 });

    const expired = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('progress-graph')
      .setAudience('session')
      .setSubject('user-a')
      .setExpirationTime(1)
      .sign(signingKey());
    await expect(verifySession(expired)).rejects.toMatchObject({ status: 401 });
  });

  it('gives Bearer credentials priority and accepts the session cookie on its own', async () => {
    configureKey();
    const cookie = `pg_session=${await signSession('cookie-user')}`;
    const url = 'http://localhost/api/auth/me';
    const authorization = `Bearer ${await signSession('bearer-user')}`;
    await expect(requireAuth(new Request(url, { headers: { authorization, cookie } })))
      .resolves.toEqual({ userId: 'bearer-user' });
    await expect(requireAuth(new Request(url, { headers: { cookie } })))
      .resolves.toEqual({ userId: 'cookie-user' });
    await expect(requireAuth(new Request(url, { headers: { authorization: 'Bearer invalid', cookie } })))
      .rejects.toMatchObject({ status: 401 });
  });

  it('requires a configured production key', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_SECRET', '');
    expect(() => signingKey()).toThrow('AUTH_SECRET is required');
  });
});
