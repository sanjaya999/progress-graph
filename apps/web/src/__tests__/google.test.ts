import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as begin } from '@/app/api/auth/google/route';
import { GET as callback } from '@/app/api/auth/google/callback/route';
import { mobileRedirectUri } from '@/lib/google-oauth';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Google OAuth redirects', () => {
  it.each([
    'progressgraph://auth/callback',
    'progressgraph:///auth/callback',
    'progressgraph-staging://auth/callback',
    'exp://192.168.1.2:8081/--/auth/callback',
  ])('allows mobile callback %s', (url) => {
    expect(mobileRedirectUri(url)).toBe(url);
  });

  it.each([
    'https://outside.example/auth',
    '//outside.example/auth',
    'javascript:alert(1)',
    'progressgraph:callback',
    'progressgraph://',
    'progressgraph://user@callback',
    'progressgraph://callback\n',
    'progressgraph-staging://',
    'progressgraph-staging://user@callback',
    'progressgraph-evil://auth/callback',
    'progressgraph-staging-evil://auth/callback',
    'javascript://auth/callback',
    'exp:///auth',
  ])('rejects mobile callback %s', (url) => {
    expect(() => mobileRedirectUri(url)).toThrow('Invalid mobile redirect URI');
  });

  it('sets a short-lived state cookie and rejects a callback with mismatched state', async () => {
    vi.stubEnv('AUTH_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://progress.example');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client-id');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', randomBytes(32).toString('hex'));
    const start = await begin(new Request(
      'https://progress.example/api/auth/google?platform=mobile&redirectUri=progressgraph%3A%2F%2Fauth%2Fcallback',
    ));
    expect(start.status).toBe(302);
    const destination = new URL(start.headers.get('location')!);
    expect(destination.origin).toBe('https://accounts.google.com');
    expect(destination.searchParams.get('redirect_uri')).toBe('https://progress.example/api/auth/google/callback');
    expect(destination.searchParams.get('code_challenge_method')).toBe('S256');
    expect(destination.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    const stateCookie = start.headers.get('set-cookie')!;
    expect(stateCookie).toMatch(/Max-Age=600/);
    expect(stateCookie).toMatch(/HttpOnly/);
    expect(stateCookie).toMatch(/SameSite=lax/i);

    const failed = await callback(new Request('https://progress.example/api/auth/google/callback?state=invalid&code=test', {
      headers: { cookie: stateCookie.split(';')[0] },
    }));
    expect(failed.status).toBe(400);
    expect(await failed.json()).toEqual({ error: 'Invalid or expired Google sign-in state' });
    expect(failed.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });
});
