import { dateKeyOf, EVENT } from './screenTime.ts';
import type { RawUsageEvents } from './screenTime.ts';

export interface Night {
  lastUse: number;
  firstUse: number;
  totalMs: number;
  checks: number;
  lastApp: string | null;
}

/** Finished nights keyed by local wake date. */
export type Nights = Record<string, Night>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface PhoneDown {
  time: number;
  app: string | null;
  checks: number;
}

/** A bedtime after midnight follows one before midnight. */
export function bedtimeMinutes(time: number): number {
  const date = new Date(time);
  const hour = date.getHours();
  return (hour < 12 ? hour + 24 : hour) * 60 + date.getMinutes();
}

/**
 * Pair a known screen-off with the next sustained pickup. Require two hours
 * inside 8 PM to noon, and reject gaps over 16 hours (missing records). Keep
 * the actual endpoints, including an early bedtime or a late wake-up.
 */
export function estimateNights(raw: RawUsageEvents, now: number, hidden: ReadonlySet<string>) {
  const nights: Nights = {};
  let down: PhoneDown | null = null;
  let pickup: number | null = null;
  let app: string | null = null;
  let poweredOff = false;

  function finish(start: PhoneDown, wake: number) {
    const totalMs = wake - start.time;
    if (totalMs < 2 * HOUR || totalMs > 16 * HOUR) return;
    const date = new Date(wake);
    const evening = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1, 20).getTime();
    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();
    if (Math.min(wake, noon) - Math.max(start.time, evening) < 2 * HOUR) return;
    const key = dateKeyOf(wake);
    if ((nights[key]?.totalMs ?? 0) < totalMs) {
      nights[key] = { lastUse: start.time, firstUse: wake, totalMs, checks: start.checks, lastApp: start.app };
    }
  }

  for (let i = 0; i < raw.times.length; i++) {
    const time = raw.times[i];
    if (time > now) break;
    const type = raw.types[i];
    if (type === EVENT.startup) {
      // An unannounced reboot loses the preceding off time.
      if (!poweredOff) down = null;
      poweredOff = false;
      pickup = null;
      app = null;
    } else if (type === EVENT.screenOff || type === EVENT.shutdown) {
      poweredOff = type === EVENT.shutdown;
      if (down && pickup !== null && time - pickup < MINUTE) {
        down.checks++;
      } else if (!down || pickup !== null) {
        if (down && pickup !== null) finish(down, pickup);
        down = { time, app, checks: 0 };
      }
      app = null;
      pickup = null;
    } else if (type === EVENT.screenOn || type === EVENT.keyguardHidden || type === EVENT.resumed) {
      poweredOff = false;
      if (type === EVENT.resumed) {
        const name = raw.packageNames[raw.packages[i]];
        if (!name || hidden.has(name)) continue;
        app = name;
      }
      pickup ??= time;
    }
  }
  // If this app is the first pickup, revisit it once it can be distinguished from a check.
  let recheckAt: number | null = null;
  if (down && pickup !== null) {
    if (now - pickup >= MINUTE) finish(down, pickup);
    else if (pickup - down.time >= 2 * HOUR) recheckAt = pickup + MINUTE;
  }
  return { nights, recheckAt };
}

export function rememberNights(kept: Nights, fresh: Nights, now: number): Nights {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - 179);
  const first = dateKeyOf(cutoff.getTime());
  const last = dateKeyOf(now);
  const result: Nights = {};
  for (const source of [kept, fresh]) {
    for (const [key, night] of Object.entries(source)) {
      if (key < first || key > last || night.firstUse > now) continue;
      // The oldest day Android returns can be partial.
      if (!result[key] || night.totalMs >= result[key].totalMs) result[key] = night;
    }
  }
  return result;
}

export function averageNight(nights: readonly Night[]) {
  if (!nights.length) return null;
  const totalMs = nights.reduce((sum, night) => sum + night.totalMs, 0) / nights.length;
  const minutes = nights.reduce((sum, night) => sum + bedtimeMinutes(night.lastUse), 0) / nights.length;
  return { totalMs, bedtime: new Date(2000, 0, 1, 0, Math.round(minutes)).getTime() };
}
