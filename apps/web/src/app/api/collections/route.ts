import { collectionListQuerySchema, computeCollectionSummaries, createCollectionSchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { collections } from '@/db/schema';
import { historyStart, momentumHistory, scoreHistory } from '@/lib/analytics';
import { authenticated } from '@/lib/auth';
import { listCollections, scoreCollection } from '@/lib/collections';
import { todayKey } from '@/lib/dates';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { range, includeArchived, dateKey = todayKey() } = readQuery(request, collectionListQuerySchema);
  historyStart(dateKey, range);
  const [rows, history] = await Promise.all([
    listCollections(userId, includeArchived),
    momentumHistory(userId, dateKey),
  ]);
  const records = rows.map(scoreCollection);
  const summaries = computeCollectionSummaries({
    ...scoreHistory(history), collections: records, endDateKey: dateKey, range, includeArchived,
  });
  const recordsById = new Map(records.map((record) => [record.id, record]));
  return json({ collections: summaries.map((summary) => ({ ...recordsById.get(summary.id), ...summary })) });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, createCollectionSchema);
  const [collection] = await getDb().insert(collections).values({ ...input, userId }).returning();
  return json({ collection: publicRecord(collection) }, 201);
});
