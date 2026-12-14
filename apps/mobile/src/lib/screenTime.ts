/**
 * Screen time from Android's usage record. The native module hands over raw
 * events; this file pairs them into visits (one app on screen from a start to an
 * end) and every total the Screen time screen shows. Free of React and native
 * code, so it runs under `node --test`.
 */

/** Parallel arrays, one entry per event, as `modules/screen-time` returns them. */
export interface RawUsageEvents {
  types: number[];
  times: number[];
  /** Index into `packageNames`. */
  packages: number[];
  /** Index into `classNames`. */
  classes: number[];
  packageNames: string[];
  classNames: string[];
}

/** `UsageEvents.Event` types the native side keeps. */
export const EVENT = {
  resumed: 1,
  paused: 2,
  stopped: 23,
  screenOn: 15,
  screenOff: 16,
  keyguardShown: 17,
  keyguardHidden: 18,
  shutdown: 26,
  startup: 27,
} as const;

/** One app on screen without a break. `app` is its package name. */
export interface Visit {
  app: string;
  start: number;
  end: number;
}

export interface Usage {
  /** Chronological and non-overlapping. */
  visits: Visit[];
  unlocks: number[];
  screenOns: number[];
  screenOffs: number[];
  /** The oldest event Android still keeps; days before it have no record. Null when there are none. */
  since: number | null;
}

export interface Range {
  start: number;
  end: number;
}

/** An app leaving and coming back within this is one visit: an activity change inside it, or a glance home. */
const MERGE_GAP_MS = 2_000;
/** Shorter visits are trampolines and launch flicker, not use. */
const MIN_VISIT_MS = 1_000;

/**
 * One app owns the screen at a time. An app's visit starts when one of its
 * activities resumes and ends when its last resumed activity pauses, another app
 * resumes, or the screen goes off. A visit still open at the end runs to `now`.
 */
export function buildUsage(raw: RawUsageEvents, { now, hidden }: { now: number; hidden: ReadonlySet<string> }): Usage {
  const visits: Visit[] = [];
  const unlocks: number[] = [];
  const screenOns: number[] = [];
  const screenOffs: number[] = [];
  // Asserted, not annotated: `close` reassigns it, and narrowing to `null` here would hide that.
  let current = null as { app: string; start: number; activities: Set<string> } | null;

  const push = (app: string, start: number, end: number) => {
    if (hidden.has(app) || end <= start) return;
    const last = visits[visits.length - 1];
    if (last && last.app === app && start - last.end <= MERGE_GAP_MS) last.end = Math.max(last.end, end);
    else visits.push({ app, start, end });
  };
  const close = (time: number) => {
    if (current) push(current.app, current.start, time);
    current = null;
  };

  for (let index = 0; index < raw.types.length; index++) {
    const time = raw.times[index];
    const app = raw.packageNames[raw.packages[index]];
    const activity = raw.classNames[raw.classes[index]];
    switch (raw.types[index]) {
      case EVENT.resumed:
        if (current && current.app !== app) close(time);
        current ??= { app, start: time, activities: new Set() };
        current.activities.add(activity);
        break;
      case EVENT.paused:
      case EVENT.stopped:
        if (current?.app === app) {
          current.activities.delete(activity);
          if (current.activities.size === 0) close(time);
        }
        break;
      case EVENT.screenOff:
        screenOffs.push(time);
        close(time);
        break;
      case EVENT.shutdown:
        close(time);
        break;
      case EVENT.startup:
        // The phone went down without telling us when; the open visit's end is unknown.
        current = null;
        break;
      case EVENT.screenOn:
        screenOns.push(time);
        break;
      case EVENT.keyguardHidden:
        unlocks.push(time);
        break;
    }
  }
  close(now);

  return {
    visits: visits.filter((visit) => visit.end - visit.start >= MIN_VISIT_MS),
    unlocks,
    screenOns,
    screenOffs,
    since: raw.times.length ? raw.times[0] : null,
  };
}

/** The visits overlapping `range`, cut to it. */
export function clip(visits: readonly Visit[], range: Range): Visit[] {
  const out: Visit[] = [];
  for (const visit of visits) {
    const start = Math.max(visit.start, range.start);
    const end = Math.min(visit.end, range.end);
    if (end > start) out.push({ app: visit.app, start, end });
  }
  return out;
}

const length = (visit: Visit) => visit.end - visit.start;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Local midnight to the next, so a 23- or 25-hour day keeps its real length. */
export function dayRange(day: Date): Range {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}

/** Milliseconds on screen in each of the day's 24 local hours. */
export function byHour(visits: readonly Visit[], day: Range): number[] {
  const date = new Date(day.start);
  const edges = Array.from({ length: 25 }, (_, hour) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour).getTime(),
  );
  return edges.slice(0, 24).map((start, hour) => sum(clip(visits, { start, end: edges[hour + 1] }).map(length)));
}

export interface AppTotal {
  app: string;
  ms: number;
  opens: number;
  longestMs: number;
  first: number;
  last: number;
}

/** One row per app, most time first. */
export function appTotals(visits: readonly Visit[]): AppTotal[] {
  const totals = new Map<string, AppTotal>();
  for (const visit of visits) {
    const total = totals.get(visit.app);
    if (total) {
      total.ms += length(visit);
      total.opens += 1;
      total.longestMs = Math.max(total.longestMs, length(visit));
      total.first = Math.min(total.first, visit.start);
      total.last = Math.max(total.last, visit.end);
    } else {
      totals.set(visit.app, { app: visit.app, ms: length(visit), opens: 1, longestMs: length(visit), first: visit.start, last: visit.end });
    }
  }
  return [...totals.values()].sort((a, b) => b.ms - a.ms || a.app.localeCompare(b.app));
}

export interface DayStats {
  range: Range;
  /** False for a day older than Android's record: its zeros are unknown, not calm. */
  hasData: boolean;
  totalMs: number;
  unlocks: number;
  /** The first unlock, or the first screen-on on a phone without a lock screen. */
  firstPickup: number | null;
  longest: Visit | null;
  hours: number[];
  apps: AppTotal[];
  visits: Visit[];
}

export function dayStats(usage: Usage, range: Range): DayStats {
  const visits = clip(usage.visits, range);
  const inRange = (time: number) => time >= range.start && time < range.end;
  const unlocks = usage.unlocks.filter(inRange);
  return {
    range,
    hasData: usage.since !== null && usage.since < range.end,
    totalMs: sum(visits.map(length)),
    unlocks: unlocks.length,
    firstPickup: unlocks[0] ?? usage.screenOns.find(inRange) ?? visits[0]?.start ?? null,
    longest: visits.reduce<Visit | null>((best, visit) => (!best || length(visit) > length(best) ? visit : best), null),
    hours: byHour(visits, range),
    apps: appTotals(visits),
    visits,
  };
}

/** The `count` days ending with `last`, oldest first. */
export function dayRanges(last: Date, count: number): Range[] {
  return Array.from({ length: count }, (_, index) =>
    dayRange(new Date(last.getFullYear(), last.getMonth(), last.getDate() - (count - 1 - index))),
  );
}

export interface WeekStats {
  days: DayStats[];
  totalMs: number;
  /** Over the days Android has a record of. */
  averageMs: number;
  unlocks: number;
  busiest: DayStats | null;
  /** Among finished days only: today is always the calmest by noon. */
  calmest: DayStats | null;
  apps: AppTotal[];
}

export function weekStats(usage: Usage, ranges: readonly Range[], now: number): WeekStats {
  const days = ranges.map((range) => dayStats(usage, range));
  const known = days.filter((day) => day.hasData && day.range.start <= now);
  const totalMs = sum(known.map((day) => day.totalMs));
  const finished = known.filter((day) => day.range.end <= now);
  const pick = (list: DayStats[], better: (a: DayStats, b: DayStats) => boolean) =>
    list.reduce<DayStats | null>((best, day) => (!best || better(day, best) ? day : best), null);
  return {
    days,
    totalMs,
    averageMs: known.length ? totalMs / known.length : 0,
    unlocks: sum(known.map((day) => day.unlocks)),
    busiest: pick(known, (a, b) => a.totalMs > b.totalMs),
    calmest: pick(finished, (a, b) => a.totalMs < b.totalMs),
    apps: appTotals(known.flatMap((day) => day.visits)),
  };
}

/** Names for `ApplicationInfo.category`. */
const CATEGORY_NAMES: Record<number, string> = {
  0: 'Games',
  1: 'Audio',
  2: 'Video',
  3: 'Photos',
  4: 'Social',
  5: 'News',
  6: 'Maps',
  7: 'Productivity',
  8: 'Accessibility',
};

export function categoryName(category: number | undefined): string {
  return (category !== undefined && CATEGORY_NAMES[category]) || 'Other';
}

export interface CategoryTotal {
  name: string;
  ms: number;
}

/** Time per category, most first, with Other always last. */
export function categoryTotals(apps: readonly AppTotal[], categoryOf: (app: string) => number | undefined): CategoryTotal[] {
  const totals = new Map<string, number>();
  for (const app of apps) {
    const name = categoryName(categoryOf(app.app));
    totals.set(name, (totals.get(name) ?? 0) + app.ms);
  }
  return [...totals]
    .map(([name, ms]) => ({ name, ms }))
    .sort((a, b) => Number(a.name === 'Other') - Number(b.name === 'Other') || b.ms - a.ms);
}

/** "4h 32m", "38m", "<1m" or "0m". */
export function formatDuration(ms: number): string {
  if (ms <= 0) return '0m';
  if (ms < 60_000) return '<1m';
  const minutes = Math.round(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** The 12-hour clock: hour 0 is 12 AM, hour 13 is 1 PM. */
function twelve(hour: number): { hour: number; meridiem: 'AM' | 'PM' } {
  return { hour: hour % 12 || 12, meridiem: hour % 24 < 12 ? 'AM' : 'PM' };
}

/** "7:05 AM" or "10:41 PM". */
export function formatClock(time: number): string {
  const date = new Date(time);
  const { hour, meridiem } = twelve(date.getHours());
  return `${hour}:${String(date.getMinutes()).padStart(2, '0')} ${meridiem}`;
}

/** "6 AM" or "12 PM", for chart axes. */
export function hourTick(hour: number): string {
  const { hour: shown, meridiem } = twelve(hour);
  return `${shown} ${meridiem}`;
}

/** "9–10 PM" for hour 21; "11 AM–12 PM" when the hour crosses noon or midnight. */
export function hourLabel(hour: number): string {
  const from = twelve(hour);
  const to = twelve(hour + 1);
  return from.meridiem === to.meridiem ? `${from.hour}–${to.hour} ${to.meridiem}` : `${hourTick(hour)}–${hourTick(hour + 1)}`;
}

/** Daily limits offered on the Screen time screen. */
export const LIMIT_PRESETS_MS = [30, 60, 90, 120, 150, 180, 240, 300, 360].map((minutes) => minutes * 60_000);

/** How close to the limit "near" starts; the phone notifies here too. */
export const LIMIT_WARN_MS = 15 * 60_000;

export interface LimitStatus {
  kind: 'under' | 'near' | 'over';
  usedMs: number;
  limitMs: number;
  /** Zero once over. */
  remainingMs: number;
  /** Zero while under. */
  overMs: number;
  /** Of the limit, uncapped: 130 when 30% over. */
  percent: number;
}

export function limitStatus(usedMs: number, limitMs: number): LimitStatus {
  const remainingMs = Math.max(0, limitMs - usedMs);
  return {
    kind: usedMs >= limitMs ? 'over' : remainingMs <= LIMIT_WARN_MS ? 'near' : 'under',
    usedMs,
    limitMs,
    remainingMs,
    overMs: Math.max(0, usedMs - limitMs),
    percent: limitMs > 0 ? (usedMs / limitMs) * 100 : 0,
  };
}

export interface LimitHistory {
  /** Days with a record, today included while it runs. */
  daysKnown: number;
  daysUnder: number;
  /** Days in a row under the limit, ending with the latest; today counts while it is under. */
  streak: number;
  /** The mean excess on days that went over; zero when none did. */
  averageOverMs: number;
}

export function limitHistory(
  days: readonly DayStats[],
  limitMs: number,
  now: number,
  used: (day: DayStats) => number = (day) => day.totalMs,
): LimitHistory {
  const known = days.filter((day) => day.hasData && day.range.start <= now);
  const under = (day: DayStats) => used(day) < limitMs;
  const over = known.filter((day) => !under(day));
  let streak = 0;
  for (let index = known.length - 1; index >= 0 && under(known[index]); index--) streak++;
  return {
    daysKnown: known.length,
    daysUnder: known.length - over.length,
    streak,
    averageOverMs: over.length ? sum(over.map((day) => used(day) - limitMs)) / over.length : 0,
  };
}

/** Categories that pull you in: games, video and social. */
export const DISTRACTING_CATEGORIES: ReadonlySet<number> = new Set([0, 2, 4]);

/** What the daily limit counts: every app, or only distracting ones, so reading and maps stay free. */
export type LimitScope = 'all' | 'distracting';

export function limitUsedMs(day: DayStats, scope: LimitScope, isDistracting: (app: string) => boolean): number {
  return scope === 'all' ? day.totalMs : sum(day.apps.filter((app) => isDistracting(app.app)).map((app) => app.ms));
}

/** A distracting visit this long without a break is a long scroll. */
export const LONG_SCROLL_MS = 20 * 60_000;

/** An unlock that ends with the screen off within this is a check, not a use. */
const QUICK_CHECK_MS = 60_000;
/** A morning counts as clean when the first distracting app waits this long after the first pickup. */
export const CLEAN_MORNING_MS = 30 * 60_000;

export interface Habits {
  /** Unlocks put away again within a minute. */
  quickChecks: number;
  /** The longest gap between visits from the first to the last use of the day. */
  longestBreakMs: number;
  /** Time on screen from 11 PM to midnight and from midnight to 5 AM. */
  nightMs: number;
  /** Distracting visits of `LONG_SCROLL_MS` or more, longest first. */
  longScrolls: Visit[];
  /** How the day started; null before the first pickup. */
  morning: {
    pickup: number;
    firstApp: string | null;
    /** The first visit to a distracting app, if any that day. */
    distraction: Visit | null;
    clean: boolean;
  } | null;
}

export function habits(usage: Usage, day: DayStats, isDistracting: (app: string) => boolean): Habits {
  const inRange = (time: number) => time >= day.range.start && time < day.range.end;
  const offs = usage.screenOffs;
  let quickChecks = 0;
  let off = 0;
  for (const unlock of usage.unlocks) {
    if (!inRange(unlock)) continue;
    while (off < offs.length && offs[off] <= unlock) off++;
    if (off < offs.length && offs[off] - unlock < QUICK_CHECK_MS) quickChecks++;
  }

  let longestBreakMs = 0;
  for (let index = 1; index < day.visits.length; index++) {
    longestBreakMs = Math.max(longestBreakMs, day.visits[index].start - day.visits[index - 1].end);
  }

  const pickup = day.firstPickup;
  const after = pickup === null ? [] : day.visits.filter((visit) => visit.end > pickup);
  const distraction = after.find((visit) => isDistracting(visit.app)) ?? null;
  return {
    quickChecks,
    longestBreakMs,
    nightMs: sum(day.hours.slice(0, 5)) + day.hours[23],
    longScrolls: day.visits
      .filter((visit) => isDistracting(visit.app) && length(visit) >= LONG_SCROLL_MS)
      .sort((a, b) => length(b) - length(a)),
    morning:
      pickup === null
        ? null
        : {
            pickup,
            firstApp: after[0]?.app ?? null,
            distraction,
            clean: !distraction || distraction.start - pickup >= CLEAN_MORNING_MS,
          },
  };
}

/** Local `YYYY-MM-DD` of a day's start. */
export function dateKeyOf(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** What one finished day is kept as, long after Android forgets it. */
export interface DaySummary {
  totalMs: number;
  unlocks: number;
}

/** Finished days with a record, keyed by date, merged over what was kept before. */
export function rememberDays(kept: Record<string, DaySummary>, days: readonly DayStats[], now: number, keepDays = 180): Record<string, DaySummary> {
  const next = { ...kept };
  for (const day of days) {
    // A day Android only partly remembers would be kept too low; keep it only when its start is on record.
    if (day.range.end > now || !day.hasData) continue;
    next[dateKeyOf(day.range.start)] = { totalMs: day.totalMs, unlocks: day.unlocks };
  }
  const keys = Object.keys(next).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - keepDays))) delete next[key];
  return next;
}

/**
 * The check-ins a goal linked to the daily limit should get: done for a finished day
 * under it, not done for any day already over (today included, since that cannot be undone).
 * Days that already have a check-in, or ended before the link was made, are left alone.
 */
export function limitCheckIns(
  days: readonly DayStats[],
  limitMs: number,
  now: number,
  linkedAt: number,
  checkedIn: ReadonlySet<string>,
  used: (day: DayStats) => number = (day) => day.totalMs,
): Array<{ dateKey: string; status: 'done' | 'not_done' }> {
  const out: Array<{ dateKey: string; status: 'done' | 'not_done' }> = [];
  for (const day of days) {
    const dateKey = dateKeyOf(day.range.start);
    if (!day.hasData || day.range.end <= linkedAt || day.range.start > now || checkedIn.has(dateKey)) continue;
    if (used(day) >= limitMs) out.push({ dateKey, status: 'not_done' });
    else if (day.range.end <= now) out.push({ dateKey, status: 'done' });
  }
  return out;
}

export interface Impact {
  /** Mean share of daily goals done (semi counts half), 0 to 100. */
  calm: { days: number; percent: number };
  busy: { days: number; percent: number };
  /** The screen time that splits the two groups: the limit, or the median day. */
  splitMs: number;
  byLimit: boolean;
}

/** Fewer days per side than this and the comparison is noise. */
export const IMPACT_MIN_DAYS = 3;

/**
 * Goal completion on calmer days against busier ones. Null until each side has
 * enough days. `completion` maps a date key to 0..1, or is missing when no daily goal existed.
 */
export function impact(
  days: Record<string, Pick<DaySummary, 'totalMs'>>,
  completion: ReadonlyMap<string, number>,
  limitMs: number | null,
): Impact | null {
  const rows = Object.entries(days)
    .filter(([key]) => completion.has(key))
    .map(([key, day]) => ({ ms: day.totalMs, done: completion.get(key) ?? 0 }));
  if (rows.length < IMPACT_MIN_DAYS * 2) return null;
  const sorted = rows.map((row) => row.ms).sort((a, b) => a - b);
  const splitMs = limitMs ?? sorted[Math.floor(sorted.length / 2)];
  const calm = rows.filter((row) => row.ms < splitMs);
  const busy = rows.filter((row) => row.ms >= splitMs);
  if (calm.length < IMPACT_MIN_DAYS || busy.length < IMPACT_MIN_DAYS) return null;
  const mean = (list: typeof rows) => Math.round((sum(list.map((row) => row.done)) / list.length) * 100);
  return {
    calm: { days: calm.length, percent: mean(calm) },
    busy: { days: busy.length, percent: mean(busy) },
    splitMs,
    byLimit: limitMs !== null,
  };
}

/**
 * Share of daily goals done on each date (semi counts half), counting the goals
 * that existed that day. Dates with none are left out. `skip` is the goal the
 * limit itself checks in, which would only measure screen time against itself.
 */
export function dailyCompletion(
  goals: ReadonlyArray<{ id: string; cadence: string; createdAt: string; archivedAt?: string | null }>,
  checkIns: ReadonlyArray<{ goalId: string; periodKey: string; status: string }>,
  dateKeys: readonly string[],
  skip: string | null,
): Map<string, number> {
  const daily = goals.filter((goal) => goal.cadence === 'daily' && goal.id !== skip);
  const status = new Map(checkIns.map((row) => [`${row.goalId}|${row.periodKey}`, row.status]));
  const out = new Map<string, number>();
  for (const dateKey of dateKeys) {
    const live = daily.filter(
      (goal) =>
        dateKeyOf(Date.parse(goal.createdAt)) <= dateKey &&
        (!goal.archivedAt || dateKeyOf(Date.parse(goal.archivedAt)) > dateKey),
    );
    if (!live.length) continue;
    const score = live.reduce((total, goal) => {
      const value = status.get(`${goal.id}|${dateKey}`);
      return total + (value === 'done' ? 1 : value === 'semi_done' ? 0.5 : 0);
    }, 0);
    out.set(dateKey, score / live.length);
  }
  return out;
}
