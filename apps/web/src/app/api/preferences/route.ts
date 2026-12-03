import { updatePreferencesSchema } from '@progress-graph/core';
import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { DEFAULT_USER_PREFERENCES, userPreferences } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { json, preflight, readBody } from '@/lib/http';
import { preferencesFor, preferencesRecord } from '@/lib/preferences';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => json({ preferences: await preferencesFor(userId) }));

export const PUT = authenticated(async (request, userId) => {
  const input = await readBody(request, updatePreferencesSchema);
  const [row] = await getDb().insert(userPreferences).values({ ...DEFAULT_USER_PREFERENCES, ...input, userId })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { ...input, updatedAt: sql`now()` } })
    .returning();
  return json({ preferences: preferencesRecord(row) });
});
