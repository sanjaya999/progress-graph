import { createGoalSchema } from '@progress-graph/core';
import { z } from 'zod';
import { getDb } from '@/db';
import { goals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateKeySchema } from '@/lib/dates';
import { currentCheckIns, listCheckIns, listGoals } from '@/lib/goals';
import { json, preflight, readBody, readQuery } from '@/lib/http';
import { publicRecord } from '@/lib/records';

const querySchema = z.strictObject({
  includeArchived: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  dateKey: dateKeySchema.optional(),
});

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { includeArchived, dateKey } = readQuery(request, querySchema);
  const [rows, checkIns] = await Promise.all([
    listGoals(userId, includeArchived),
    dateKey ? listCheckIns(userId, dateKey, dateKey) : [],
  ]);
  return json({
    goals: rows.map(publicRecord),
    ...(dateKey ? { checkIns: currentCheckIns(rows, checkIns, dateKey).map(publicRecord) } : {}),
  });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, createGoalSchema);
  const [goal] = await getDb().insert(goals).values({ ...input, userId }).returning();
  return json({ goal: publicRecord(goal) }, 201);
});
