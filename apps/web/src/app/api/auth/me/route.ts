import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { publicUser, requireAuth } from '@/lib/auth';
import { api, HttpError, json, preflight } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = api(async (request) => {
  const { userId } = await requireAuth(request);
  const user = await getDb().query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw new HttpError(401, 'Invalid or expired session');
  return json({ user: publicUser(user) });
});
