import { and, asc, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db';
import { collections } from '@/db/schema';
import { databaseCode, HttpError } from './http';
import { publicRecord } from './records';

export function ownedCollection(userId: string, id: string) {
  return and(eq(collections.userId, userId), eq(collections.id, id));
}

export async function requireCollection(userId: string, id: string) {
  const row = await getDb().query.collections.findFirst({ where: ownedCollection(userId, id) });
  if (!row) throw new HttpError(404, 'Collection not found');
  return row;
}

export function listCollections(userId: string, includeArchived = false) {
  return getDb().select().from(collections)
    .where(and(eq(collections.userId, userId), includeArchived ? undefined : isNull(collections.archivedAt)))
    .orderBy(asc(collections.createdAt), asc(collections.id));
}

export function scoreCollection(row: typeof collections.$inferSelect) {
  return {
    ...publicRecord(row),
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

export async function withOwnedCollection<T>(userId: string, id: string | null | undefined, write: () => Promise<T>) {
  if (id) await requireCollection(userId, id);
  try {
    return await write();
  } catch (error) {
    // The collection may be deleted after the ownership read and before the write.
    if (id && databaseCode(error) === '23503') throw new HttpError(404, 'Collection not found');
    throw error;
  }
}
