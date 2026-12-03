import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, createRemoteJWKSet, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { nutritionTargets, users } from '@/db/schema';
import { signingKey } from './auth';
import { configuredOrigin, cookieValue, databaseCode, HttpError } from './http';

const CALLBACK_PATH = '/api/auth/google/callback';
const STATE_COOKIE = 'pg_google_oauth';
const STATE_TTL_SECONDS = 10 * 60;
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

const stateSchema = z.object({
  state: z.string().min(1),
  verifier: z.string().min(1),
  nonce: z.string().min(1),
  redirectUri: z.string().optional(),
});

export function mobileRedirectUri(value: string): string {
  if (value.length > 1500 || !/^(?:progressgraph(?:-staging)?|exp):\/\//i.test(value) || /[\s\\\p{Cc}]/u.test(value)) {
    throw new HttpError(400, 'Invalid mobile redirect URI');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, 'Invalid mobile redirect URI');
  }
  if (url.username || url.password || (!url.hostname && (url.protocol === 'exp:' || url.pathname.length < 2))) {
    throw new HttpError(400, 'Invalid mobile redirect URI');
  }
  return url.href;
}

function getGoogleConfig(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new HttpError(404, 'Google sign-in is disabled');

  const origin = configuredOrigin();
  if (!origin && process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_APP_URL is required for Google OAuth in production');
  }

  const appOrigin = origin ?? new URL(request.url).origin;
  return { clientId, clientSecret, appOrigin, callbackUrl: new URL(CALLBACK_PATH, appOrigin).href };
}

function stateCookie(response: NextResponse, token: string) {
  response.cookies.set(STATE_COOKIE, token, {
    path: CALLBACK_PATH,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: token ? STATE_TTL_SECONDS : 0,
  });
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

export function clearGoogleState(response: Response) {
  if (response instanceof NextResponse) stateCookie(response, '');
  return response;
}

export async function startGoogleOAuth(request: Request, redirectUri?: string) {
  const { clientId, callbackUrl } = getGoogleConfig(request);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');

  const cookie = await new SignJWT({ state, verifier, nonce, redirectUri })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience('google-oauth-state')
    .setExpirationTime(new Date(Date.now() + STATE_TTL_SECONDS * 1000))
    .sign(signingKey());

  const location = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  location.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();

  return stateCookie(NextResponse.redirect(location, 302), cookie);
}

async function readGoogleState(request: Request) {
  const cookie = cookieValue(request, STATE_COOKIE);
  if (!cookie) throw new HttpError(400, 'Google sign-in has expired');
  const key = signingKey();

  try {
    const { payload } = await jwtVerify(cookie, key, {
      algorithms: ['HS256'],
      audience: 'google-oauth-state',
      requiredClaims: ['exp'],
    });
    const state = stateSchema.parse(payload);
    const returnedState = new URL(request.url).searchParams.get('state');
    if (returnedState && returnedState.length === state.state.length
      && timingSafeEqual(Buffer.from(returnedState), Buffer.from(state.state))) return state;
  } catch {
    // An invalid, expired, or mismatched state requires a fresh authorization request.
  }
  throw new HttpError(400, 'Invalid or expired Google sign-in state');
}

const tokenSchema = z.object({ access_token: z.string().min(1), id_token: z.string().min(1) });
const googleProfileSchema = z.object({
  sub: z.string().min(1),
  email: z.email().transform((email) => email.toLowerCase()),
  email_verified: z.literal(true),
  name: z.string().trim().min(1).optional(),
  picture: z.url({ protocol: /^https$/ }).optional(),
});

async function googleJson<T>(url: string, schema: z.ZodType<T>, init: RequestInit) {
  try {
    const response = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (response.ok) return schema.parse(await response.json());
  } catch {
    // Keep provider error details and credentials out of client responses.
  }
  throw new HttpError(502, 'Unable to verify Google sign-in');
}

async function verifiedGoogleProfile(tokens: z.output<typeof tokenSchema>, clientId: string, nonce: string) {
  const idToken = await jwtVerify(tokens.id_token, GOOGLE_JWKS, {
    algorithms: ['RS256'],
    audience: clientId,
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    requiredClaims: ['exp', 'sub', 'nonce'],
  }).catch(() => {
    throw new HttpError(401, 'Invalid Google identity');
  });

  const profile = await googleJson(
    'https://openidconnect.googleapis.com/v1/userinfo',
    googleProfileSchema,
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  const claims = idToken.payload;
  if (claims.nonce !== nonce || claims.sub !== profile.sub || claims.email_verified !== true
    || typeof claims.email !== 'string' || claims.email.toLowerCase() !== profile.email) {
    throw new HttpError(401, 'Invalid Google identity');
  }

  // Google is authoritative for Gmail and verified Workspace addresses.
  const linkByEmail = profile.email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && claims.hd.length > 0);
  return { profile, linkByEmail };
}

async function upsertGoogleUser(profile: z.output<typeof googleProfileSchema>, linkByEmail: boolean) {
  const db = getDb();
  const avatarUrl = profile.picture ?? null;
  const googleId = profile.sub;
  const [known] = await db.update(users).set({ avatarUrl }).where(eq(users.googleId, googleId)).returning();
  let user = known;

  if (!user) {
    const insert = db.insert(users).values({
      email: profile.email,
      name: (profile.name ?? profile.email.split('@')[0]).slice(0, 120),
      googleId,
      avatarUrl,
    });
    try {
      [user] = await (linkByEmail
        ? insert.onConflictDoUpdate({
            target: users.email,
            set: { googleId, avatarUrl },
            setWhere: isNull(users.googleId),
          })
        : insert.onConflictDoNothing()).returning();
    } catch (error) {
      if (databaseCode(error) !== '23505') throw error;
    }
    if (!user) {
      const existing = await db.query.users.findFirst({ where: eq(users.googleId, googleId) });
      if (!existing) throw new HttpError(409, 'Email is already linked to an account');
      user = existing;
    }
  }

  await db.insert(nutritionTargets).values({ userId: user.id }).onConflictDoNothing();
  return user;
}

export async function finishGoogleOAuth(request: Request) {
  const { clientId, clientSecret, appOrigin, callbackUrl } = getGoogleConfig(request);
  const state = await readGoogleState(request);
  const query = new URL(request.url).searchParams;
  if (query.has('error')) throw new HttpError(400, 'Google sign-in was declined');
  const code = query.get('code');
  if (!code) throw new HttpError(400, 'Missing Google authorization code');

  const tokens = await googleJson('https://oauth2.googleapis.com/token', tokenSchema, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: callbackUrl,
      code,
      code_verifier: state.verifier,
    }),
  });
  const { profile, linkByEmail } = await verifiedGoogleProfile(tokens, clientId, state.nonce);
  const user = await upsertGoogleUser(profile, linkByEmail);
  return { user, appOrigin, redirectUri: state.redirectUri };
}
