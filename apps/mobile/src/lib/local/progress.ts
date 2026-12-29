/**
 * Goals, check-ins, notes, collections and the momentum views built on them,
 * as progress-graph-web's routes and `lib/analytics.ts` answer them.
 */
import {
  addDays,
  analyticsQuerySchema,
  collectionDetailQuerySchema,
  collectionListQuerySchema,
  computeCollectionSummaries,
  computeGhostComparison,
  computeHeatmap,
  computeMomentumAndScores,
  computeOutcomeDistribution,
  computeWeekdayPattern,
  createCollectionSchema,
  createGoalSchema,
  formatPeriodLabel,
  getDateKeysInRange,
  getPeriodEndDateKey,
  getPeriodKeyForCadence,
  getPeriodStartDateKey,
  goalListQuerySchema,
  goalPeriodKey,
  oneDaySpan,
  STATUS_SCORE_FACTOR,
  updateCollectionSchema,
  updateGoalSchema,
  upsertCheckInSchema,
  upsertDailyNoteSchema,
} from '@progress-graph/core';
import type { AnalyticsRange, Cadence, CheckInStatus, ComputeMomentumOptions } from '@progress-graph/core';

import { ApiError } from '../api';
import { generateUuid } from '../uuid';
import type { Db } from './db';
import { fail, now, readBody, readQuery, timestamp, todayKey } from './http';
import type { Handler } from './http';
import { checkInDeleteSchema, checkInFilterSchema, dateQuerySchema } from './inputs';
import { latestWeightFor, nutritionFor, nutritionTrendFor, weightHistory } from './nutrition';
import type { Route } from './router';
import { byId, first, insert, list, remove, removeById, update, upsert } from './store';
import { checkIns, collections, goals, notes, reminders } from './tables';
import type { BindValue, CheckInRecord, CollectionRecord, GoalRecord, NoteRecord } from './tables';

const CADENCES: readonly Cadence[] = ['daily', 'weekly', 'monthly'];
const PERIOD_KEY_LENGTH: Record<Cadence, number> = { daily: 10, weekly: 8, monthly: 7 };
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const;

function periodCadence(periodKey: string): Cadence {
  if (periodKey.length === 10) return 'daily';
  return periodKey.includes('-W') ? 'weekly' : 'monthly';
}

/** Without archived goals the list holds the one-day goals of `dateKey` only. With them it holds every one. */
function listGoals(db: Db, includeArchived: boolean, collectionId?: string, dateKey?: string): Promise<GoalRecord[]> {
  const where = [
    includeArchived ? '1' : dateKey === undefined ? 'archivedAt IS NULL' : '(archivedAt IS NULL OR onDate = ?)',
    collectionId === undefined ? '1' : 'collectionId = ?',
  ];
  return list(
    db, goals,
    `WHERE ${where.join(' AND ')}
     ORDER BY CASE cadence WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, sortOrder, createdAt, id`,
    ...(includeArchived || dateKey === undefined ? [] : [dateKey]),
    ...(collectionId === undefined ? [] : [collectionId]),
  );
}

/**
 * Check-ins whose period overlaps `from`..`to`: a period's canonical key falls
 * between the keys holding the two dates. Stored keys keep their cadence.
 */
function listCheckIns(db: Db, from?: string, to?: string, collectionId?: string): Promise<CheckInRecord[]> {
  const where: string[] = [];
  const params: BindValue[] = [];
  if (from || to) {
    const windows = CADENCES.map((cadence) => {
      const bounds = [`length(periodKey) = ${PERIOD_KEY_LENGTH[cadence]}`];
      if (from) {
        bounds.push('periodKey >= ?');
        params.push(getPeriodKeyForCadence(from, cadence));
      }
      if (to) {
        bounds.push('periodKey <= ?');
        params.push(getPeriodKeyForCadence(to, cadence));
      }
      return `(${bounds.join(' AND ')})`;
    });
    where.push(`(${windows.join(' OR ')})`);
  }
  if (collectionId !== undefined) {
    where.push(`goalId IN (SELECT id FROM ${goals.name} WHERE collectionId = ?)`);
    params.push(collectionId);
  }
  return list(db, checkIns, `${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY periodKey, goalId`, ...params);
}

/** Each goal's check-in for the period containing `dateKey`, and a one-day goal's for its day. */
function currentCheckIns(goalRows: readonly GoalRecord[], checkInRows: readonly CheckInRecord[], dateKey: string) {
  const periods = new Map(goalRows.map((goal) => [goal.id, goalPeriodKey(goal, dateKey)]));
  return checkInRows.filter((checkIn) => periods.get(checkIn.goalId) === checkIn.periodKey);
}

async function requireCollection(db: Db, id: string): Promise<CollectionRecord> {
  const collection = await byId(db, collections, id);
  if (!collection) fail(404, 'Collection not found');
  return collection;
}

function listCollections(db: Db, includeArchived = false): Promise<CollectionRecord[]> {
  return list(db, collections, `${includeArchived ? '' : 'WHERE archivedAt IS NULL'} ORDER BY createdAt, id`);
}

/** The first day a range covers, or undefined for all time. A 400 when the window leaves the calendar. */
function historyStart(endDateKey: string, range: AnalyticsRange): string | undefined {
  try {
    getPeriodEndDateKey(endDateKey, 'weekly');
    const start = range === 'all' ? undefined : addDays(endDateKey, 1 - RANGE_DAYS[range]);
    getPeriodStartDateKey(getPeriodKeyForCadence(start ?? endDateKey, 'weekly'), 'weekly');
    return start;
  } catch (error) {
    if (error instanceof RangeError) fail(400, 'dateKey is outside the supported history window');
    throw error;
  }
}

/** Every goal, archived ones too, and their check-ins up to `dateKey`: earlier records date the start of tracking. */
async function momentumHistory(db: Db, dateKey: string, collectionId?: string) {
  const [goalRows, checkInRows] = await Promise.all([
    listGoals(db, true, collectionId),
    listCheckIns(db, undefined, dateKey, collectionId),
  ]);
  return { goals: goalRows, checkIns: checkInRows };
}

function momentumViews(
  history: Pick<ComputeMomentumOptions, 'goals' | 'checkIns'>,
  endDateKey: string,
  range: AnalyticsRange,
  cadenceFilter: Cadence | 'all',
) {
  const options = { ...history, endDateKey, range, cadenceFilter };
  const { points, summary } = computeMomentumAndScores(options);
  const dailyPoints = cadenceFilter === 'weekly' || cadenceFilter === 'monthly'
    ? computeMomentumAndScores({ ...options, dailyAxis: true }).points
    : points;

  let heatmapPoints = dailyPoints;
  if (range === '7d' || range === '30d') {
    let heatmapRange: AnalyticsRange = '90d';
    try {
      historyStart(endDateKey, heatmapRange);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      heatmapRange = 'all';
    }
    heatmapPoints = computeMomentumAndScores({ ...options, range: heatmapRange, dailyAxis: true }).points;
  }

  return {
    points: points.map(({ doneWeight, semiDoneWeight, notDoneWeight, ...point }) => point),
    summary,
    heatmap: computeHeatmap(heatmapPoints, 90, endDateKey),
    weekdayPattern: computeWeekdayPattern(dailyPoints),
    outcomeDistribution: computeOutcomeDistribution(points),
    ghost: computeGhostComparison({ ...options, current: points }),
  };
}

function recentNotes(db: Db, dateKey: string, startDateKey?: string): Promise<NoteRecord[]> {
  return list(
    db, notes,
    `WHERE dateKey <= ? ${startDateKey ? 'AND dateKey >= ?' : ''} ORDER BY dateKey DESC LIMIT 14`,
    ...(startDateKey ? [dateKey, startDateKey] : [dateKey]),
  );
}

const listGoalsRoute: Handler = async (context) => {
  const { db } = context;
  const { includeArchived, dateKey, collectionId } = readQuery(goalListQuerySchema, context);
  if (collectionId) await requireCollection(db, collectionId);
  const [rows, periodRows, oneDayRows] = await Promise.all([
    listGoals(db, includeArchived, collectionId, dateKey),
    dateKey ? listCheckIns(db, dateKey, dateKey, collectionId) : [],
    dateKey && includeArchived
      ? list(db, checkIns, `WHERE goalId IN (SELECT id FROM ${goals.name} WHERE onDate IS NOT NULL)`)
      : [],
  ]);
  const checkInRows = [...new Map([...periodRows, ...oneDayRows].map((row) => [row.id, row])).values()];
  return { goals: rows, ...(dateKey ? { checkIns: currentCheckIns(rows, checkInRows, dateKey) } : {}) };
};

const createGoal: Handler = async (context) => {
  const { db } = context;
  const input = readBody(createGoalSchema, context);
  if (input.onDate && input.cadence !== 'daily') fail(400, 'A one-day goal must be daily');
  if (input.collectionId) await requireCollection(db, input.collectionId);
  const goal: GoalRecord = {
    id: generateUuid(),
    collectionId: input.collectionId ?? null,
    title: input.title,
    category: input.category,
    description: input.description ?? null,
    cadence: input.cadence,
    weight: input.weight,
    sortOrder: 0,
    createdAt: now(),
    archivedAt: null,
    onDate: input.onDate ?? null,
    ...(input.onDate ? oneDaySpan(input.onDate) : {}),
  };
  await insert(db, goals, goal);
  return { goal };
};

/** What follows a one-day goal to its new day: a Done and the reminder. Null makes the goal and its reminder repeat. */
async function moveOneDayRecords(db: Db, goalId: string, onDate: string | null): Promise<void> {
  const reminder = await first(db, reminders, 'WHERE goalId = ?', goalId);
  if (reminder) await update(db, reminders, reminder.id, onDate ? { dateKey: onDate, enabled: true } : { dateKey: null });
  if (!onDate) return;
  await remove(db, checkIns, "WHERE goalId = ? AND status <> 'done'", goalId);
  await db.runAsync(`UPDATE ${checkIns.name} SET periodKey = ? WHERE goalId = ?`, [onDate, goalId]);
}

const updateGoal: Handler = async (context) => {
  const { db } = context;
  const { archivedAt, onDate, ...input } = readBody(updateGoalSchema, context);
  if (input.collectionId) await requireCollection(db, input.collectionId);
  const saved = await byId(db, goals, context.params.id);
  if (!saved) fail(404, 'Goal not found');
  const day = onDate === undefined ? saved.onDate : onDate;
  if (day) {
    // Its history would be lost: a one-day goal counts on nothing but its day.
    if (!saved.onDate) fail(400, 'A repeating goal cannot become a one-day goal');
    if (input.cadence && input.cadence !== 'daily') fail(400, 'A one-day goal must be daily');
    if (archivedAt !== undefined) fail(400, 'A one-day goal ends with its day');
  }
  const moved = day !== saved.onDate;
  const at = now();
  const span = !moved ? {} : day ? { onDate: day, ...oneDaySpan(day) }
    : { onDate: null, archivedAt: null, createdAt: saved.createdAt < at ? saved.createdAt : at };
  const goal = await update(db, goals, saved.id, { ...input, archivedAt: timestamp(archivedAt), ...span });
  if (moved) await moveOneDayRecords(db, saved.id, day);
  return { goal };
};

const removeGoal: Handler = async ({ db, params }) => {
  if (!(await removeById(db, goals, params.id))) fail(404, 'Goal not found');
  await remove(db, checkIns, 'WHERE goalId = ?', params.id);
  return { ok: true };
};

const listCheckInsRoute: Handler = async (context) => {
  const { from, to } = readQuery(checkInFilterSchema, context);
  return { checkIns: await listCheckIns(context.db, from, to) };
};

const upsertCheckIn: Handler = async (context) => {
  const { db } = context;
  const input = readBody(upsertCheckInSchema, context);
  const goal = await byId(db, goals, input.goalId);
  if (!goal) fail(404, 'Goal not found');
  if (goal.cadence !== periodCadence(input.periodKey)) fail(400, 'periodKey must match the goal cadence');
  if (goal.onDate && goal.onDate !== input.periodKey) fail(400, `periodKey must be ${goal.onDate}, the goal's only day`);
  const at = now();
  const checkIn: CheckInRecord = { id: generateUuid(), ...input, note: input.note ?? null, createdAt: at, updatedAt: at };
  await upsert(db, checkIns, checkIn, ['goalId', 'periodKey'], ['status', 'note', 'updatedAt']);
  return { checkIn: await first(db, checkIns, 'WHERE goalId = ? AND periodKey = ?', input.goalId, input.periodKey) };
};

const removeCheckIn: Handler = async (context) => {
  const { db } = context;
  const { goalId, periodKey } = readQuery(checkInDeleteSchema, context);
  const deleted = await remove(db, checkIns, 'WHERE goalId = ? AND periodKey = ?', goalId, periodKey);
  if (!deleted && !(await byId(db, goals, goalId))) fail(404, 'Goal not found');
  return { ok: true };
};

const getNote: Handler = async (context) => {
  const { dateKey = todayKey() } = readQuery(dateQuerySchema, context);
  return { note: await first(context.db, notes, 'WHERE dateKey = ?', dateKey) };
};

const saveNote: Handler = async (context) => {
  const { db } = context;
  const { dateKey, content, gratitude } = readBody(upsertDailyNoteSchema, context);
  const note: NoteRecord = { id: generateUuid(), dateKey, content: content ?? '', gratitude: gratitude ?? null, updatedAt: now() };
  // Only the fields sent are written, so saving gratitude never clears the reflection.
  await upsert(db, notes, note, ['dateKey'], [
    ...(content === undefined ? [] : ['content' as const]),
    ...(gratitude === undefined ? [] : ['gratitude' as const]),
    'updatedAt',
  ]);
  return { note: await first(db, notes, 'WHERE dateKey = ?', dateKey) };
};

const getAnalytics: Handler = async (context) => {
  const { db } = context;
  const { range, cadence, dateKey = todayKey(), collectionId } = readQuery(analyticsQuerySchema, context);
  const startDateKey = historyStart(dateKey, range);
  const collectionRows = await listCollections(db, Boolean(collectionId));
  if (collectionId && !collectionRows.some(({ id }) => id === collectionId)) fail(404, 'Collection not found');

  const [all, nutritionTrend, { series: weightSeries }, dailyNotes] = await Promise.all([
    momentumHistory(db, dateKey),
    nutritionTrendFor(db, dateKey, startDateKey),
    weightHistory(db, dateKey, startDateKey),
    recentNotes(db, dateKey, startDateKey),
  ]);
  const scopedGoals = collectionId ? all.goals.filter((goal) => goal.collectionId === collectionId) : all.goals;
  const goalIds = new Set(scopedGoals.map(({ id }) => id));
  const scopedCheckIns = collectionId ? all.checkIns.filter(({ goalId }) => goalIds.has(goalId)) : all.checkIns;
  const views = momentumViews({ goals: scopedGoals, checkIns: scopedCheckIns }, dateKey, range, cadence);
  const collectionSummaries = computeCollectionSummaries({
    ...all, collections: collectionRows, endDateKey: dateKey, range,
  });
  return { ...views, nutritionTrend, weightSeries, dailyNotes, collectionSummaries };
};

const listCollectionsRoute: Handler = async (context) => {
  const { db } = context;
  const { range, includeArchived, dateKey = todayKey() } = readQuery(collectionListQuerySchema, context);
  historyStart(dateKey, range);
  const [rows, history] = await Promise.all([listCollections(db, includeArchived), momentumHistory(db, dateKey)]);
  const summaries = computeCollectionSummaries({
    ...history, collections: rows, endDateKey: dateKey, range, includeArchived,
  });
  const byIdMap = new Map(rows.map((row) => [row.id, row]));
  return { collections: summaries.map((summary) => ({ ...byIdMap.get(summary.id), ...summary })) };
};

const createCollection: Handler = async (context) => {
  const input = readBody(createCollectionSchema, context);
  const collection: CollectionRecord = {
    id: generateUuid(),
    name: input.name,
    description: input.description ?? null,
    color: input.color,
    startDate: input.startDate ?? null,
    targetDate: input.targetDate ?? null,
    createdAt: now(),
    archivedAt: null,
  };
  await insert(context.db, collections, collection);
  return { collection };
};

const getCollection: Handler = async (context) => {
  const { db } = context;
  const { range, cadence, dateKey = todayKey() } = readQuery(collectionDetailQuerySchema, context);
  historyStart(dateKey, range);
  const collection = await requireCollection(db, context.params.id);
  const history = await momentumHistory(db, dateKey, collection.id);
  const scopedGoals = cadence === 'all' ? history.goals : history.goals.filter((goal) => goal.cadence === cadence);
  const goalIds = new Set(scopedGoals.map((goal) => goal.id));
  return {
    collection,
    goals: scopedGoals,
    checkIns: history.checkIns.filter((checkIn) => goalIds.has(checkIn.goalId)),
    ...momentumViews(history, dateKey, range, cadence),
  };
};

const updateCollection: Handler = async (context) => {
  const { db } = context;
  const { archivedAt, ...input } = readBody(updateCollectionSchema, context);
  const current = await byId(db, collections, context.params.id);
  if (!current) fail(404, 'Collection not found');
  // The server's table checks a partial edit against the stored sprint dates.
  const startDate = input.startDate === undefined ? current.startDate : input.startDate;
  const targetDate = input.targetDate === undefined ? current.targetDate : input.targetDate;
  if (startDate && targetDate && targetDate < startDate) {
    fail(400, 'Invalid input', [{ path: 'targetDate', message: 'targetDate must be on or after startDate' }]);
  }
  return { collection: await update(db, collections, current.id, { ...input, archivedAt: timestamp(archivedAt) }) };
};

const removeCollection: Handler = async ({ db, params }) => {
  if (!(await removeById(db, collections, params.id))) fail(404, 'Collection not found');
  await db.runAsync(`UPDATE ${goals.name} SET collectionId = NULL WHERE collectionId = ?`, [params.id]);
  return { ok: true };
};

const widgetSummary: Handler = async (context) => {
  const { db } = context;
  const { dateKey = todayKey() } = readQuery(dateQuerySchema, context);
  historyStart(dateKey, '7d');
  const [history, { target, summary: nutrition }, latestWeight, collectionRows] = await Promise.all([
    momentumHistory(db, dateKey),
    nutritionFor(db, dateKey),
    latestWeightFor(db, dateKey),
    listCollections(db),
  ]);
  const scoring = { ...history, endDateKey: dateKey, range: 'all' } as const;
  const { summary, points } = computeMomentumAndScores(scoring);
  const topCollections = computeCollectionSummaries({ ...scoring, collections: collectionRows })
    .sort((a, b) => b.netDelta - a.netDelta)
    .slice(0, 3)
    .map(({ id, name, color, streakDays, netDelta, avgCompletionRate }) => ({
      id, name, color, streakDays, netDelta, avgCompletionRate,
    }));

  // Stored timestamps are UTC ISO strings, so their first ten characters are the server's UTC day.
  const active = history.goals.filter((goal) => goal.createdAt.slice(0, 10) <= dateKey
    && (!goal.archivedAt || goal.archivedAt.slice(0, 10) >= dateKey));
  const statuses = new Map(currentCheckIns(active, history.checkIns, dateKey).map((row) => [row.goalId, row.status]));
  const today = active.map(({ id, title, weight }) => {
    const status: CheckInStatus = statuses.get(id) ?? 'pending';
    return { id, title, weight, status };
  });
  const todayScores = today.reduce((totals, { weight, status }) => {
    if (status === 'pending') return totals;
    totals.scoredWeight += weight;
    totals.earnedWeight += weight * STATUS_SCORE_FACTOR[status];
    totals.done += Number(status === 'done');
    totals.semiDone += Number(status === 'semi_done');
    return totals;
  }, { scoredWeight: 0, earnedWeight: 0, done: 0, semiDone: 0 });

  const recent = new Map(points.slice(-7).map((point) => [point.periodKey, point]));
  const sparkline7d = getDateKeysInRange(dateKey, 7).map((day) => {
    const point = recent.get(day);
    return {
      dateKey: day,
      label: point?.label ?? formatPeriodLabel(day, 'daily'),
      index: point?.index ?? summary.startIndex,
      delta: point?.delta ?? 0,
      completionRate: point?.completionRate ?? null,
    };
  });
  const delta7d = sparkline7d.reduce((delta, point) => delta + point.delta, 0);

  return {
    dateKey,
    momentumIndex: summary.currentIndex,
    delta7d,
    trendStatus: delta7d > 0 ? 'climbing' : delta7d < 0 ? 'declining' : 'steady',
    streakDays: summary.streakDays,
    bestStreakDays: summary.bestStreakDays,
    todayCompletionRate: todayScores.scoredWeight ? (todayScores.earnedWeight * 100) / todayScores.scoredWeight : null,
    todayDoneCount: todayScores.done,
    todaySemiDoneCount: todayScores.semiDone,
    todayTotalCount: today.length,
    sparkline7d,
    calorieTarget: target.calories,
    waterTargetMl: target.waterMl,
    nutrition,
    latestWeight,
    topGoals: today.sort((a, b) => b.weight - a.weight).slice(0, 3),
    topCollections,
  };
};

export const progressRoutes: Route<Handler>[] = [
  { method: 'GET', pattern: '/api/goals', handler: listGoalsRoute },
  { method: 'POST', pattern: '/api/goals', handler: createGoal },
  { method: 'PATCH', pattern: '/api/goals/:id', handler: updateGoal },
  { method: 'DELETE', pattern: '/api/goals/:id', handler: removeGoal },
  { method: 'GET', pattern: '/api/checkins', handler: listCheckInsRoute },
  { method: 'POST', pattern: '/api/checkins', handler: upsertCheckIn },
  { method: 'DELETE', pattern: '/api/checkins', handler: removeCheckIn },
  { method: 'GET', pattern: '/api/notes', handler: getNote },
  { method: 'POST', pattern: '/api/notes', handler: saveNote },
  { method: 'GET', pattern: '/api/analytics', handler: getAnalytics },
  { method: 'GET', pattern: '/api/collections', handler: listCollectionsRoute },
  { method: 'POST', pattern: '/api/collections', handler: createCollection },
  { method: 'GET', pattern: '/api/collections/:id', handler: getCollection },
  { method: 'PATCH', pattern: '/api/collections/:id', handler: updateCollection },
  { method: 'DELETE', pattern: '/api/collections/:id', handler: removeCollection },
  { method: 'GET', pattern: '/api/widget/summary', handler: widgetSummary },
];
