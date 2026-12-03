import { collectionDetailQuerySchema, updateCollectionSchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { collections } from '@/db/schema';
import { historyStart, momentumHistory, momentumViews, scoreHistory } from '@/lib/analytics';
import { authenticated } from '@/lib/auth';
import { ownedCollection, requireCollection } from '@/lib/collections';
import { todayKey } from '@/lib/dates';
import { databaseCode, HttpError, json, preflight, readBody, readQuery } from '@/lib/http';
import type { IdContext } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const { range, cadence, dateKey = todayKey() } = readQuery(request, collectionDetailQuerySchema);
  historyStart(dateKey, range);
  const collection = await requireCollection(userId, id);
  const history = scoreHistory(await momentumHistory(userId, dateKey, id));
  const goals = cadence === 'all' ? history.goals : history.goals.filter((goal) => goal.cadence === cadence);
  const goalIds = new Set(goals.map((goal) => goal.id));
  const checkIns = history.checkIns.filter((checkIn) => goalIds.has(checkIn.goalId));
  return json({ collection: publicRecord(collection), goals, checkIns, ...momentumViews(history, dateKey, range, cadence) });
});

export const PATCH = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const { archivedAt, ...input } = await readBody(request, updateCollectionSchema);
  try {
    const [collection] = await getDb().update(collections)
      .set({ ...input, archivedAt: typeof archivedAt === 'string' ? new Date(archivedAt) : archivedAt })
      .where(ownedCollection(userId, id)).returning();
    if (!collection) throw new HttpError(404, 'Collection not found');
    return json({ collection: publicRecord(collection) });
  } catch (error) {
    // The database checks partial edits against the stored sprint dates atomically.
    if (databaseCode(error) === '23514') {
      throw new HttpError(400, 'Invalid input', [{ path: 'targetDate', message: 'targetDate must be on or after startDate' }]);
    }
    throw error;
  }
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const [collection] = await getDb().delete(collections)
    .where(ownedCollection(userId, id)).returning({ id: collections.id });
  if (!collection) throw new HttpError(404, 'Collection not found');
  return json({ ok: true });
});
