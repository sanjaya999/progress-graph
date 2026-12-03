import { analyticsQuerySchema, computeCollectionSummaries } from '@progress-graph/core';
import { historyStart, momentumHistory, momentumViews, nutritionTrendFor, recentNotes, scoreHistory } from '@/lib/analytics';
import { authenticated } from '@/lib/auth';
import { listCollections, scoreCollection } from '@/lib/collections';
import { todayKey } from '@/lib/dates';
import { HttpError, json, preflight, readQuery } from '@/lib/http';
import { weightHistory } from '@/lib/weight';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { range, cadence, dateKey = todayKey(), collectionId } = readQuery(request, analyticsQuerySchema);
  const startDateKey = historyStart(dateKey, range);
  const collectionRows = listCollections(userId, Boolean(collectionId)).execute();
  if (collectionId && !(await collectionRows).some(({ id }) => id === collectionId)) {
    throw new HttpError(404, 'Collection not found');
  }

  const [collections, history, nutritionTrend, { series: weightSeries }, dailyNotes] = await Promise.all([
    collectionRows,
    momentumHistory(userId, dateKey),
    nutritionTrendFor(userId, dateKey, startDateKey),
    weightHistory(userId, dateKey, startDateKey),
    recentNotes(userId, dateKey, startDateKey),
  ]);

  const all = scoreHistory(history);
  const goals = collectionId ? all.goals.filter((goal) => goal.collectionId === collectionId) : all.goals;
  const goalIds = new Set(goals.map(({ id }) => id));
  const checkIns = collectionId ? all.checkIns.filter(({ goalId }) => goalIds.has(goalId)) : all.checkIns;
  const views = momentumViews({ goals, checkIns }, dateKey, range, cadence);
  const collectionSummaries = computeCollectionSummaries({
    ...all, collections: collections.map(scoreCollection), endDateKey: dateKey, range,
  });

  return json({ ...views, nutritionTrend, weightSeries, dailyNotes, collectionSummaries });
});
