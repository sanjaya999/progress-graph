import type { Cadence, CheckIn, RecordedCheckInStatus } from '@progress-graph/core';

// Use core's calendar directly so Node's strip-types tests can also load it.
import {
  addDays,
  formatDateKey,
  getPeriodEndDateKey,
  getPeriodKeyForCadence,
  getPeriodStartDateKey,
} from '../../../../packages/core/src/periods.ts';
import type { NutritionDay } from './api';
import { bedtimeMinutes } from './sleep.ts';
import type { Night } from './sleep.ts';

export type GoalSource =
  | { kind: 'workout' | 'weight' | 'screen' }
  | { kind: 'protein' | 'calories' | 'waterMl'; target?: number }
  | { kind: 'sleep'; hours: number }
  | { kind: 'bedtime'; time: string }
  | { kind: 'steps'; target?: number }
  | { kind: 'walkKm'; target: number }
  | { kind: 'walkMin'; target: number };

export interface AutoRule {
  source: GoalSource;
  /** Number of distinct qualifying days in the goal's period. */
  days: number;
}

export interface GoalLink extends AutoRule {
  goalId: string;
  linkedAt: number;
  /** Only a goal created by Screen time follows the limit's title. */
  followLimit?: boolean;
  cleared?: string[];
  /** Closed days in longer periods, so a month never needs 31 nutrition requests. */
  results?: DailyResults;
}

export interface DayFacts {
  workout?: boolean;
  nutrition?: Pick<NutritionDay, 'summary' | 'target' | 'weightLog' | 'logs'>;
  screen?: { usedMs: number; limitMs: number };
  night?: Night;
  walk?: { steps: number | null; targetSteps: number; walkKm: number | null; walkMin: number | null };
}

const HOUR = 3_600_000;
// At close, reaching 75% of a minimum or going up to 25% over calories
// earns Semi. Screen time, bedtime and presence checks stay binary.
const PARTIAL = 0.75;

function minimum(value: number, target: number): RecordedCheckInStatus | null {
  if (!(target > 0)) return null;
  return value >= target ? 'done' : value >= target * PARTIAL ? 'semi_done' : 'not_done';
}

/** Missing evidence is unknown. Never award a calorie goal for an empty food log. */
function result(source: GoalSource, facts: DayFacts): RecordedCheckInStatus | null {
  const { workout, nutrition, screen, night } = facts;
  switch (source.kind) {
    case 'workout':
      return workout === undefined ? null : workout ? 'done' : 'not_done';
    case 'weight':
      return nutrition?.weightLog === undefined ? null : nutrition.weightLog ? 'done' : 'not_done';
    case 'waterMl':
    case 'protein':
      return nutrition ? minimum(nutrition.summary[source.kind], source.target ?? nutrition.target[source.kind]) : null;
    case 'calories': {
      if (!nutrition?.logs.length) return null;
      const target = source.target ?? nutrition.target.calories;
      const value = nutrition.summary.calories;
      return value <= target ? 'done' : value <= target * 1.25 ? 'semi_done' : 'not_done';
    }
    case 'screen':
      return screen ? (screen.usedMs < screen.limitMs ? 'done' : 'not_done') : null;
    case 'sleep':
      return night ? minimum(night.totalMs, source.hours * HOUR) : null;
    case 'bedtime': {
      if (!night) return null;
      const [hour, minute] = source.time.split(':').map(Number);
      const deadline = (hour < 12 ? hour + 24 : hour) * 60 + minute;
      return bedtimeMinutes(night.lastUse) <= deadline ? 'done' : 'not_done';
    }
    case 'steps': {
      const walk = facts.walk;
      if (!walk || walk.steps === null) return null;
      return minimum(walk.steps, source.target ?? walk.targetSteps);
    }
    case 'walkKm': {
      const walk = facts.walk;
      if (!walk || walk.walkKm === null) return null;
      return minimum(walk.walkKm, source.target);
    }
    case 'walkMin': {
      const walk = facts.walk;
      if (!walk || walk.walkMin === null) return null;
      return minimum(walk.walkMin, source.target);
    }
  }
}

/** Only successes that can already be established are written during a day. */
export function dayResult(source: GoalSource, facts: DayFacts, closed: boolean) {
  if (!closed && (source.kind === 'calories' || source.kind === 'screen')) return null;
  const status = result(source, facts);
  return closed || status === 'done' ? status : null;
}

export const catchUpStart = (today: string) => addDays(today, -3);

export interface AutoPeriod {
  periodKey: string;
  dates: string[];
  closed: boolean;
}

/** The four local dates including today, expanded to whole linked weeks/months. */
export function openPeriods(link: GoalLink, cadence: Cadence, today: string, rows: readonly Pick<CheckIn, 'goalId' | 'periodKey'>[]) {
  const linked = formatDateKey(new Date(link.linkedAt));
  const first = catchUpStart(today);
  const periods: AutoPeriod[] = [];
  for (let day = linked > first ? linked : first; day <= today;) {
    const periodKey = getPeriodKeyForCadence(day, cadence);
    const start = getPeriodStartDateKey(periodKey, cadence);
    const dates: string[] = [];
    day = start < linked ? linked : start;
    while (day <= today && getPeriodKeyForCadence(day, cadence) === periodKey) {
      dates.push(day);
      day = addDays(day, 1);
    }
    if (link.cleared?.includes(periodKey) || rows.some((row) => row.goalId === link.goalId && row.periodKey === periodKey)) continue;
    periods.push({ periodKey, dates, closed: day <= today });
  }
  return periods;
}

export type DailyResults = Record<string, RecordedCheckInStatus>;

/** A qualifying day counts once. Partial days never add up to a full day. */
export function periodResult(period: AutoPeriod, cadence: Cadence, targetDays: number, results: DailyResults): RecordedCheckInStatus | null {
  const statuses = period.dates.map((date) => results[date]);
  if (cadence === 'daily') return statuses[0] ?? null;
  const count = statuses.filter((status) => status === 'done').length;
  // A 31-day target means every day in February too.
  const target = cadence === 'monthly'
    ? Math.min(targetDays, Number(getPeriodEndDateKey(period.dates[0], cadence).slice(-2)))
    : targetDays;
  if (count >= target) return 'done';
  if (!period.closed || statuses.some((status) => !status)) return null;
  return minimum(count, target);
}

export function migrateLimit(
  links: GoalLink[],
  legacy: Pick<GoalLink, 'goalId' | 'linkedAt'>,
  goals: readonly { id: string }[],
): GoalLink[] {
  if (!legacy.goalId || !Number.isFinite(legacy.linkedAt)) return links;
  if (!goals.some((goal) => goal.id === legacy.goalId) || links.some((link) => link.goalId === legacy.goalId)) return links;
  return [...links, { ...legacy, days: 1, source: { kind: 'screen' }, followLimit: true }];
}

export function evaluatePeriods(
  link: GoalLink,
  cadence: Cadence,
  periods: AutoPeriod[],
  today: string,
  facts: Record<string, DayFacts>,
) {
  const results: DailyResults = {};
  const writes: Array<{ periodKey: string; status: RecordedCheckInStatus; autoDate: string }> = [];
  for (const period of periods) {
    for (const date of period.dates) {
      const day = facts[date];
      // A failed fetch must not erase a previously confirmed day. Removing
      // the last food entry, though, deliberately clears a calorie result.
      const emptyLog = link.source.kind === 'calories' && day?.nutrition?.logs.length === 0;
      const current = day && dayResult(link.source, day, date < today);
      const found = current ?? (emptyLog ? null : link.results?.[date]);
      if (found) results[date] = found;
    }
    const status = periodResult(period, cadence, link.days, results);
    if (status) writes.push({ periodKey: period.periodKey, status, autoDate: period.dates[period.dates.length - 1] });
  }
  // Today's positive evidence can still change before the period ends.
  delete results[today];
  const changed = cadence !== 'daily' && JSON.stringify(link.results ?? {}) !== JSON.stringify(results);
  return { writes, updated: changed ? { ...link, results } : link };
}

export interface SourceDraft {
  kind: GoalSource['kind'] | 'manual';
  amount: string;
  time: string;
  days: string;
}

export function sourceDraft(rule: AutoRule | null): SourceDraft {
  const source = rule?.source;
  return {
    kind: source?.kind ?? 'manual',
    amount: source?.kind === 'sleep' ? String(source.hours) : source && 'target' in source ? String(source.target ?? '') : '',
    time: source?.kind === 'bedtime' ? source.time : '23:00',
    days: String(rule?.days ?? 1),
  };
}

/** An empty nutrition amount follows the current target when the day is read. */
export function parseRule(draft: SourceDraft, cadence: Cadence): AutoRule | string | null {
  const { kind, amount, time } = draft;
  if (kind === 'manual') return null;
  const days = cadence === 'daily' ? 1 : Number(draft.days);
  const max = cadence === 'weekly' ? 7 : 31;
  if (!Number.isInteger(days) || days < 1 || days > max) return `Choose 1 to ${max} days`;
  const value = Number(amount.trim().replace(',', '.'));
  switch (kind) {
    case 'sleep':
      if (!(value > 0 && value <= 16)) return 'Choose up to 16 hours';
      return { days, source: { kind, hours: value } };
    case 'bedtime':
      return { days, source: { kind, time } };
    case 'calories':
    case 'protein':
    case 'waterMl':
    case 'steps':
      if (!amount.trim()) return { days, source: { kind } };
      if (!(value > 0 && value <= 1_000_000)) return 'Enter a positive target';
      return { days, source: { kind, target: value } };
    case 'walkKm':
      if (!(value > 0 && value <= 500)) return 'Enter km up to 500';
      return { days, source: { kind, target: value } };
    case 'walkMin':
      if (!(value > 0 && value <= 1440)) return 'Enter minutes up to 1440';
      return { days, source: { kind, target: value } };
    default:
      return { days, source: { kind } };
  }
}
