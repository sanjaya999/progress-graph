import { createGoalSchema, goalListQuerySchema } from '@progress-graph/core';
import { getDb } from '@/db';
import { goals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { requireCollection, withOwnedCollection } from '@/lib/collections';
import { currentCheckIns, listCheckIns, listGoals } from '@/lib/goals';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { publicRecord } from '@/lib/records';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { includeArchived, dateKey, collectionId } = readQuery(request, goalListQuerySchema);
  if (collectionId) await requireCollection(userId, collectionId);
  const [rows, checkIns] = await Promise.all([
    listGoals(userId, includeArchived, collectionId),
    dateKey ? listCheckIns(userId, dateKey, dateKey, collectionId) : [],
  ]);
  return json({
    goals: rows.map(publicRecord),
    ...(dateKey ? { checkIns: currentCheckIns(rows, checkIns, dateKey).map(publicRecord) } : {}),
  });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, createGoalSchema);
  const [goal] = await withOwnedCollection(userId, input.collectionId, () =>
    getDb().insert(goals).values({ ...input, userId }).returning());
  return json({ goal: publicRecord(goal) }, 201);
});
