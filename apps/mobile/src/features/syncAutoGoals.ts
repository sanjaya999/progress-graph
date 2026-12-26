import { AppState } from 'react-native';

import { api } from '../lib/api';
import { catchUpStart, evaluatePeriods, openPeriods } from '../lib/autoGoals';
import type { DayFacts, GoalSource } from '../lib/autoGoals';
import { todayKey } from '../lib/format';
import { adoptLimit, goalLinks, hasLegacyLimit, keepResults } from '../lib/goalLinks';
import { DISTRACTING_CATEGORIES, dateKeyOf, limitUsedMs } from '../lib/screenTime';
import { outbox } from '../lib/sync';
import { getWalkStoreSnapshot, readWalkGoalFacts } from '../lib/walk/store';
import { ScreenTime } from '../../modules/screen-time';
import { WalkTracker } from '../../modules/walk-tracker';
import { phoneHistory } from './screenTime/phoneHistory';

type Kind = GoalSource['kind'];
const nutritionKinds: Kind[] = ['protein', 'calories', 'waterMl', 'weight'];
const phoneKinds: Kind[] = ['screen', 'sleep', 'bedtime'];
const walkKinds: Kind[] = ['steps', 'walkKm', 'walkMin'];

let pickupTimer: ReturnType<typeof setTimeout> | undefined;

async function readPhone(facts: Record<string, DayFacts>) {
  if (!ScreenTime.available || !ScreenTime.hasAccess()) return;
  const { usage, days, nights, recheckAt } = await phoneHistory();
  clearTimeout(pickupTimer);
  if (recheckAt && goalLinks().some(({ source }) => source.kind === 'sleep' || source.kind === 'bedtime')) {
    pickupTimer = setTimeout(() => {
      if (AppState.currentState === 'active') void syncAutoGoals();
    }, Math.max(0, recheckAt - Date.now()));
  }
  const limitMs = ScreenTime.getDailyLimit();
  const scope = ScreenTime.getLimitScope();
  const categories = scope === 'all' ? {} : ScreenTime.categories([...new Set(usage.visits.map((visit) => visit.app))]);
  const distracting = (app: string) => DISTRACTING_CATEGORIES.has(categories[app] ?? -1);
  for (const day of days) {
    const key = dateKeyOf(day.range.start);
    if (!facts[key]) continue;
    facts[key].night = nights[key];
    if (limitMs && usage.since !== null && usage.since <= day.range.start) {
      facts[key].screen = { limitMs, usedMs: limitUsedMs(day, scope, distracting) };
    }
  }
}

async function readWalk(facts: Record<string, DayFacts>, dateKeys: string[]) {
  if (!WalkTracker.available) return;
  const scope = getWalkStoreSnapshot().scope;
  if (!scope) return;
  const walkFacts = await readWalkGoalFacts(dateKeys, scope);
  for (const [key, value] of Object.entries(walkFacts)) {
    if (facts[key]) facts[key].walk = value;
  }
}

/** One read per needed source and date, shared by every linked goal. A failed read stays unknown. */
async function readFacts(needed: Map<string, Set<Kind>>) {
  const facts: Record<string, DayFacts> = {};
  const reads: Promise<void>[] = [];
  let phone = false;
  const walkDates: string[] = [];
  for (const [dateKey, kinds] of needed) {
    const day: DayFacts = {};
    facts[dateKey] = day;
    if (kinds.has('workout')) {
      reads.push(api.gym.workouts({ dateKey, limit: 1 }).then(({ workouts }) => {
        day.workout = workouts.some((workout) => workout.dateKey === dateKey);
      }));
    }
    if (nutritionKinds.some((kind) => kinds.has(kind))) {
      reads.push(api.nutrition.day(dateKey).then((data) => { day.nutrition = data; }));
    }
    if (phoneKinds.some((kind) => kinds.has(kind))) phone = true;
    if (walkKinds.some((kind) => kinds.has(kind))) walkDates.push(dateKey);
  }
  if (phone) reads.push(readPhone(facts));
  if (walkDates.length > 0) reads.push(readWalk(facts, walkDates));
  await Promise.allSettled(reads);
  return facts;
}

async function sync() {
  const initial = goalLinks();
  if (!initial.length && !hasLegacyLimit()) return;
  await outbox.drain();
  if (outbox.hasUnsentWrites() || initial !== goalLinks()) return;
  const today = todayKey();
  const from = catchUpStart(today);
  const [{ goals }, { checkIns }] = await Promise.all([
    api.goals.list({ includeArchived: true }),
    api.checkIns.list(from, today),
  ]);
  if (initial !== goalLinks()) return;
  if (hasLegacyLimit()) await adoptLimit(goals);
  const links = goalLinks();
  const needed = new Map<string, Set<Kind>>();
  const plans = links.map((link) => {
    const goal = goals.find((row) => row.id === link.goalId && !row.archivedAt);
    if (!goal) return null;
    const periods = openPeriods(link, goal.cadence, today, checkIns);
    for (const period of periods) {
      for (const date of period.dates) {
        if (date < from) continue;
        const kinds = needed.get(date) ?? new Set<Kind>();
        kinds.add(link.source.kind);
        needed.set(date, kinds);
      }
    }
    return { cadence: goal.cadence, periods };
  });
  const facts = await readFacts(needed);
  const next = [...links];
  for (const [i, link] of links.entries()) {
    const plan = plans[i];
    if (!plan) continue;
    const { writes, updated } = evaluatePeriods(link, plan.cadence, plan.periods, today, facts);
    next[i] = updated;
    for (const write of writes) {
      if (links !== goalLinks()) return;
      await outbox.enqueue({ kind: 'checkin.upsert', goalId: link.goalId, ...write });
    }
  }
  await keepResults(links, next);
}

let running: Promise<void> | null = null;
let again = false;

/** A log settled during a read needs one more pass. Foreground sync retries failed reads. */
export function syncAutoGoals(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await sync().catch(() => {});
    } while (again);
  })().finally(() => { running = null; });
  return running;
}
