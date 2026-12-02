import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextResponse } from 'next/server';
import type { users } from '@/db/schema';
import { api, cookieValue, HttpError } from './http';

const KEY_BYTES = 64;
const SESSION_COOKIE = 'pg_session';
const ISSUER = 'progress-graph';
const SESSION_AUDIENCE = 'session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;

const devState = globalThis as typeof globalThis & { progressGraphDevAuthKey?: Uint8Array };

export function signingKey() {
  const configured = process.env.AUTH_SECRET;
  if (configured) {
    const key = new TextEncoder().encode(configured);
    if (process.env.NODE_ENV === 'production' && key.byteLength < 32) {
      throw new Error('AUTH_SECRET must be at least 32 bytes in production');
    }
    return key;
  }

  if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET is required in production');
  if (!devState.progressGraphDevAuthKey) {
    console.warn('AUTH_SECRET is unset. Using an ephemeral development key.');
    devState.progressGraphDevAuthKey = randomBytes(32);
  }
  return devState.progressGraphDevAuthKey;
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, passwordHash: string | null | undefined) {
  const match = /^scrypt:([\da-f]{32}):([\da-f]{128})$/.exec(passwordHash ?? '');
  // Perform the same derivation for unknown emails and OAuth-only accounts.
  const salt = match ? Buffer.from(match[1], 'hex') : Buffer.alloc(16);
  const expected = match ? Buffer.from(match[2], 'hex') : Buffer.alloc(KEY_BYTES);
  const actual = await derivePassword(password, salt);
  return timingSafeEqual(actual, expected) && match !== null;
}

export function signSession(userId: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(new Date(Date.now() + SESSION_SECONDS * 1000))
    .sign(signingKey());
}

export async function verifySession(token: string) {
  const key = signingKey();

  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: SESSION_AUDIENCE,
      requiredClaims: ['exp', 'sub'],
    });
    if (payload.sub) return { userId: payload.sub };
  } catch {
    // A missing, expired, or invalid token receives the same response.
  }
  throw new HttpError(401, 'Invalid or expired session');
}

export function requireAuth(request: Request) {
  const auth = request.headers.get('authorization');
  if (auth !== null) {
    const token = /^Bearer +([^\s,]+)$/i.exec(auth)?.[1];
    if (!token) throw new HttpError(401, 'Invalid Authorization header');
    return verifySession(token);
  }

  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) throw new HttpError(401, 'Authentication required');
  return verifySession(token);
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: token ? SESSION_SECONDS : 0,
  });
  return response;
}

export function publicUser(user: typeof users.$inferSelect) {
  const { id, email, name, avatarUrl, createdAt } = user;
  return { id, email, name, avatarUrl, createdAt };
}

export function authenticated<Args extends unknown[]>(
  handler: (request: Request, userId: string, ...args: Args) => Response | Promise<Response>,
) {
  return api(async (request, ...args: Args) => {
    const { userId } = await requireAuth(request);
    return handler(request, userId, ...args);
  });
}
