import { randomUUID } from 'node:crypto';
import { registerSchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { nutritionTargets, users } from '@/db/schema';
import { hashPassword, publicUser, setSessionCookie, signSession } from '@/lib/auth';
import { api, databaseCode, HttpError, json, preflight, readBody } from '@/lib/http';

export const OPTIONS = preflight;

export const POST = api(async (request) => {
  const input = await readBody(request, registerSchema);
  const email = input.email.toLowerCase();
  const id = randomUUID();
  const [passwordHash, token] = await Promise.all([hashPassword(input.password), signSession(id)]);
  const db = getDb();

  try {
    const [[user]] = await db.batch([
      db.insert(users).values({
        id,
        email,
        name: input.name ?? email.split('@')[0].slice(0, 120),
        passwordHash,
      }).returning(),
      db.insert(nutritionTargets).values({ userId: id }),
    ]);
    return setSessionCookie(json({ user: publicUser(user), token }, 201), token);
  } catch (error) {
    if (databaseCode(error) === '23505') throw new HttpError(409, 'Email is already registered');
    throw error;
  }
});
