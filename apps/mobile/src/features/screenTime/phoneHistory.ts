import { ScreenTime } from '../../../modules/screen-time';
import { buildUsage, dayRanges, dayStats, rememberDays } from '../../lib/screenTime';
import type { DaySummary } from '../../lib/screenTime';
import { estimateNights, rememberNights } from '../../lib/sleep';
import type { Nights } from '../../lib/sleep';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';

export const WINDOW_DAYS = 10;
const LOOKBACK_MS = 6 * 60 * 60 * 1000;

async function load() {
  const now = Date.now();
  const ranges = dayRanges(new Date(now), WINDOW_DAYS);
  const [raw, previousDays, previousNights] = await Promise.all([
    ScreenTime.events(ranges[0].start - LOOKBACK_MS, now),
    readJson<Record<string, DaySummary>>(STORAGE_KEYS.screenTimeDays),
    readJson<Nights>(STORAGE_KEYS.screenTimeNights),
  ]);
  const hidden = new Set(ScreenTime.hiddenPackages());
  const usage = buildUsage(raw, { now, hidden });
  const days = ranges.map((range) => dayStats(usage, range));
  const history = rememberDays(previousDays ?? {}, days, now);
  const { nights: fresh, recheckAt } = estimateNights(raw, now, hidden);
  const nights = rememberNights(previousNights ?? {}, fresh, now);
  await Promise.all([
    writeJson(STORAGE_KEYS.screenTimeDays, history),
    writeJson(STORAGE_KEYS.screenTimeNights, nights),
  ]);
  return { usage, days, history, nights, now, recheckAt };
}

// The foreground sync and the visible tab can request the same record at once.
let reading: ReturnType<typeof load> | null = null;
export function phoneHistory() {
  reading ??= load().finally(() => { reading = null; });
  return reading;
}
