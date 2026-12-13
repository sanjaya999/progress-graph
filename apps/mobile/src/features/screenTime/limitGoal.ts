/**
 * Links the daily screen time limit to a daily goal, so staying under it checks
 * the goal in (done for a calm day, miss once a day goes over) and feeds streaks
 * and the Momentum Index. Runs on launch, on return to the app, and from the
 * Screen time screen; check-ins already on a day are never overwritten.
 */
import { getPeriodKeyForCadence, weightForPriority } from '@progress-graph/core';

import { ScreenTime } from '../../../modules/screen-time';
import { api } from '../../lib/api';
import { DISTRACTING_CATEGORIES, buildUsage, dateKeyOf, dayRange, dayRanges, dayStats, formatDuration, limitCheckIns, limitUsedMs } from '../../lib/screenTime';
import type { LimitScope } from '../../lib/screenTime';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';
import { outbox } from '../../lib/sync';

export interface LimitGoalLink {
  goalId: string;
  /** Days that ended before this are not judged. */
  linkedAt: number;
}

/** Long enough to catch up after a few days away, short enough to read quickly on launch. */
const CATCH_UP_DAYS = 4;

export const readLimitGoal = () => readJson<LimitGoalLink>(STORAGE_KEYS.screenTimeGoal);

export const goalTitle = (limitMs: number, scope: LimitScope) =>
  scope === 'all' ? `Phone under ${formatDuration(limitMs)}` : `Social & video under ${formatDuration(limitMs)}`;

/** Creates a daily "Phone under 2h" goal and links it. */
export async function createLimitGoal(limitMs: number, scope: LimitScope): Promise<LimitGoalLink> {
  const { goal } = await api.goals.create({
    title: goalTitle(limitMs, scope),
    category: 'Wellbeing',
    cadence: 'daily',
    weight: weightForPriority('medium'),
  });
  const link = { goalId: goal.id, linkedAt: Date.now() };
  await writeJson(STORAGE_KEYS.screenTimeGoal, link);
  await syncLimitGoal();
  return link;
}

export async function unlinkLimitGoal(): Promise<void> {
  await writeJson(STORAGE_KEYS.screenTimeGoal, null);
}

/** Keeps the linked goal's title in step with a changed limit or scope. */
export async function renameLimitGoal(limitMs: number, scope: LimitScope): Promise<void> {
  const link = await readLimitGoal();
  if (link) await api.goals.update(link.goalId, { title: goalTitle(limitMs, scope) }).catch(() => undefined);
}

let running: Promise<number> | null = null;

/** Queues the check-ins the linked goal is owed. Returns how many. Never throws. */
export function syncLimitGoal(): Promise<number> {
  running ??= sync()
    .catch(() => 0)
    .finally(() => {
      running = null;
    });
  return running;
}

async function sync(): Promise<number> {
  const link = await readLimitGoal();
  const limitMs = ScreenTime.getDailyLimit();
  if (!link || !limitMs || !ScreenTime.available || !ScreenTime.hasAccess()) return 0;

  const now = Date.now();
  const ranges = dayRanges(new Date(now), CATCH_UP_DAYS);
  const raw = await ScreenTime.events(ranges[0].start - 6 * 60 * 60 * 1000, now);
  const usage = buildUsage(raw, { now, hidden: new Set(ScreenTime.hiddenPackages()) });
  const days = ranges.map((range) => dayStats(usage, range));

  const { checkIns } = await api.checkIns.list(dateKeyOf(ranges[0].start), dateKeyOf(dayRange(new Date(now)).start));
  const checkedIn = new Set(checkIns.filter((row) => row.goalId === link.goalId).map((row) => row.periodKey));
  const scope = ScreenTime.getLimitScope();
  const categories = scope === 'all' ? {} : ScreenTime.categories([...new Set(usage.visits.map((visit) => visit.app))]);
  const isDistracting = (app: string) => DISTRACTING_CATEGORIES.has(categories[app] ?? -1);
  const owed = limitCheckIns(days, limitMs, now, link.linkedAt, checkedIn, (day) => limitUsedMs(day, scope, isDistracting));
  for (const { dateKey, status } of owed) {
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: link.goalId, periodKey: getPeriodKeyForCadence(dateKey, 'daily'), status });
  }
  return owed.length;
}
