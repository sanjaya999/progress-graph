import {
  computeCollectionSummaries, computeMomentumAndScores, formatPeriodLabel, getDateKeysInRange, STATUS_SCORE_FACTOR,
} from '@progress-graph/core';
import type { CheckInStatus } from '@progress-graph/core';
import { historyStart, momentumHistory, scoreHistory } from '@/lib/analytics';
import { authenticated } from '@/lib/auth';
import { listCollections, scoreCollection } from '@/lib/collections';
import { dateQuerySchema, todayKey, utcDay } from '@/lib/dates';
import { currentCheckIns } from '@/lib/goals';
import { json, preflight, readQuery } from '@/lib/http';
import { nutritionFor } from '@/lib/nutrition';
import { latestWeightFor } from '@/lib/weight';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { dateKey = todayKey() } = readQuery(request, dateQuerySchema);
  historyStart(dateKey, '7d');
  const [history, { target, summary: nutrition }, latestWeight, collections] = await Promise.all([
    momentumHistory(userId, dateKey),
    nutritionFor(userId, dateKey),
    latestWeightFor(userId, dateKey),
    listCollections(userId),
  ]);
  const { goals, checkIns } = history;
  const scoring = { ...scoreHistory(history), endDateKey: dateKey, range: 'all' } as const;
  const { summary, points } = computeMomentumAndScores(scoring);
  const topCollections = computeCollectionSummaries({ ...scoring, collections: collections.map(scoreCollection) })
    .sort((a, b) => b.netDelta - a.netDelta)
    .slice(0, 3)
    .map(({ id, name, color, streakDays, netDelta, avgCompletionRate }) => ({
      id, name, color, streakDays, netDelta, avgCompletionRate,
    }));

  const active = goals.filter((goal) => utcDay(goal.createdAt) <= dateKey
    && (!goal.archivedAt || utcDay(goal.archivedAt) >= dateKey));
  const statuses = new Map(currentCheckIns(active, checkIns, dateKey).map((row) => [row.goalId, row.status]));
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

  return json({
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
  });
});
