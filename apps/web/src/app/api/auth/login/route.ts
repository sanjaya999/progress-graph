import { loginSchema } from '@progress-graph/core';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { publicUser, setSessionCookie, signSession, verifyPassword } from '@/lib/auth';
import { api, HttpError, json, preflight, readBody } from '@/lib/http';

export const OPTIONS = preflight;

export const POST = api(async (request) => {
  const input = await readBody(request, loginSchema);
  const user = await getDb().query.users.findFirst({
    where: eq(users.email, input.email.toLowerCase()),
  });
  if (!(await verifyPassword(input.password, user?.passwordHash)) || !user) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const token = await signSession(user.id);
  return setSessionCookie(json({ user: publicUser(user), token }), token);
});
