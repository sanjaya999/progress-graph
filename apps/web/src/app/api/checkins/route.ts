import { upsertCheckInSchema } from '@progress-graph/core';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db';
import { checkIns, goals } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { dateKeySchema } from '@/lib/dates';
import { listCheckIns, periodCadence } from '@/lib/goals';
import { HttpError, json, preflight, readBody, readQuery } from '@/lib/http';
import { publicRecord } from '@/lib/records';

const filterSchema = z.strictObject({
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
}).refine(({ from, to }) => !from || !to || from <= to, {
  path: ['to'],
  message: 'to must be on or after from',
});
const deleteSchema = upsertCheckInSchema.pick({ goalId: true, periodKey: true });

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { from, to } = readQuery(request, filterSchema);
  const rows = await listCheckIns(userId, from, to);
  return json({ checkIns: rows.map(publicRecord) });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, upsertCheckInSchema);
  const db = getDb();
  const cadence = periodCadence(input.periodKey);
  const ownedGoal = and(eq(goals.id, input.goalId), eq(goals.userId, userId));
  const [row] = await db.insert(checkIns).select(db.select({
    id: sql<string>`gen_random_uuid()::text`.as('id'),
    userId: goals.userId,
    goalId: goals.id,
    periodKey: sql<string>`${input.periodKey}::text`.as('period_key'),
    status: sql<typeof input.status>`${input.status}::text`.as('status'),
    note: sql<string | null>`${input.note ?? null}::text`.as('note'),
    createdAt: sql<Date>`now()`.as('created_at'),
    updatedAt: sql<Date>`now()`.as('updated_at'),
  }).from(goals).where(and(ownedGoal, eq(goals.cadence, cadence))).for('share'))
    .onConflictDoUpdate({
      target: [checkIns.goalId, checkIns.periodKey],
      set: { status: input.status, note: input.note ?? null, updatedAt: sql`now()` },
    }).returning();

  if (!row) {
    const goal = await db.query.goals.findFirst({ where: ownedGoal, columns: { id: true } });
    if (!goal) throw new HttpError(404, 'Goal not found');
    throw new HttpError(400, 'periodKey must match the goal cadence');
  }

  return json({ checkIn: publicRecord(row) });
});

export const DELETE = authenticated(async (request, userId) => {
  const { goalId, periodKey } = readQuery(request, deleteSchema);
  const db = getDb();
  const [deleted] = await db.delete(checkIns).where(and(
    eq(checkIns.userId, userId), eq(checkIns.goalId, goalId), eq(checkIns.periodKey, periodKey),
  )).returning({ id: checkIns.id });

  if (!deleted) {
    const goal = await db.query.goals.findFirst({
      where: and(eq(goals.id, goalId), eq(goals.userId, userId)),
      columns: { id: true },
    });
    if (!goal) throw new HttpError(404, 'Goal not found');
  }
  return json({ ok: true });
});
