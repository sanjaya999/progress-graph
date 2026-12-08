/**
 * Loads what the widgets draw. Runs both inside the app and in the headless
 * task, so it depends only on storage, the API client and native reads.
 */
import { displayWeight } from '@progress-graph/core';
import type { UserPreferences } from '@progress-graph/core';
import { Appearance } from 'react-native';

import { WallpaperColors } from '../../modules/wallpaper-colors';
import type { TodayLocal } from '../features/gym/today';
import { ApiError, api, getSessionKey } from '../lib/api';
import type { WidgetSummaryResponse } from '../lib/api';
import { todayKey } from '../lib/format';
import { readOfflineProfile } from '../lib/local/profile';
import { loadAppMode } from '../lib/offline';
import { seedFrom } from '../lib/palette';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from '../lib/storage';
import { goalProgress, parseWeightGoal } from '../lib/weightGoal';
import { parseWidgetConfig, widgetConfigKey } from './config';
import type { WidgetConfig } from './config';
import type { DeviceLook } from './look';
import type { CollectionStat, Facts, WeightFacts } from './views';

export type WidgetState = { kind: 'signedOut' } | { kind: 'unavailable' } | { kind: 'ready'; facts: Facts };

/** The collections the Collection widget and its settings pick from. */
const COLLECTIONS_KEY = 'pg.widgetCollections';

async function weightFacts(
  summary: WidgetSummaryResponse,
  preferences: UserPreferences | null,
  userId: string | null,
): Promise<WeightFacts | null> {
  const latest = summary.latestWeight;
  if (!latest) return null;
  const unit = preferences?.weightUnit ?? 'kg';
  const goal = userId ? parseWeightGoal(await readJson<unknown>(`${STORAGE_KEYS.weightGoal}:${userId}`)) : null;
  const progress = goal ? goalProgress(goal, latest.weightKg) : null;
  return {
    dateKey: latest.dateKey,
    current: displayWeight(latest.weightKg, unit),
    average: displayWeight(latest.movingAvg7d, unit),
    unit,
    goal: progress ? { remaining: displayWeight(progress.remainingKg, unit), reached: progress.reached } : null,
  };
}

/** Whose device-only values (weight goal, today's gym picks) the widgets read: the offline profile or the signed-in user. */
async function accountId(): Promise<string | null> {
  if ((await loadAppMode()) === 'offline') return (await readOfflineProfile().catch(() => null))?.id ?? null;
  return (await readJson<{ id: string }>(STORAGE_KEYS.user))?.id ?? null;
}

async function ready(summary: WidgetSummaryResponse, offline: boolean): Promise<WidgetState> {
  const today = todayKey();
  const [preferences, userId, gym] = await Promise.all([
    readJson<UserPreferences>(STORAGE_KEYS.preferences),
    accountId(),
    readJson<TodayLocal>(STORAGE_KEYS.gymToday),
  ]);
  return {
    kind: 'ready',
    facts: {
      summary,
      today,
      offline,
      nutritionEnabled: preferences?.nutritionEnabled ?? true,
      gymEnabled: preferences?.gymEnabled ?? true,
      schedule: preferences?.workoutSchedule ?? null,
      splitOverride: gym && gym.userId === userId && gym.dateKey === today ? gym.split : null,
      weight: await weightFacts(summary, preferences, userId),
      collections: summary.topCollections ?? [],
    },
  };
}

/** The cached snapshot, for drawing immediately while the network request runs. */
export async function loadCachedWidgetState(): Promise<WidgetState> {
  if (!(await getSessionKey())) return { kind: 'signedOut' };
  const cached = await readJson<WidgetSummaryResponse>(STORAGE_KEYS.widgetCache);
  return cached ? ready(cached, false) : { kind: 'unavailable' };
}

export async function loadWidgetState(): Promise<WidgetState> {
  const session = await getSessionKey();
  if (!session) {
    await removeKeys(STORAGE_KEYS.widgetCache, COLLECTIONS_KEY);
    return { kind: 'signedOut' };
  }
  try {
    const summary = await api.widgetSummary(todayKey(), 8_000);
    // Don't cache a reply that arrives after a sign-out or account switch.
    if ((await getSessionKey()) !== session) return loadCachedWidgetState();
    await writeJson(STORAGE_KEYS.widgetCache, summary);
    return ready(summary, false);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await removeKeys(STORAGE_KEYS.widgetCache, COLLECTIONS_KEY);
      return { kind: 'signedOut' };
    }
    const cached = await readJson<WidgetSummaryResponse>(STORAGE_KEYS.widgetCache);
    return cached ? ready(cached, true) : { kind: 'unavailable' };
  }
}

/** Every active collection, climbing fastest first, as the summary orders its top three. */
export async function loadCollections(fresh: boolean): Promise<CollectionStat[] | null> {
  const session = await getSessionKey();
  if (!session) return null;
  if (fresh) {
    try {
      const { collections } = await api.collections.list({ dateKey: todayKey() });
      if ((await getSessionKey()) !== session) return readJson<CollectionStat[]>(COLLECTIONS_KEY);
      const stats = collections
        .map(({ id, name, color, streakDays, netDelta, avgCompletionRate }) => ({
          id,
          name,
          color,
          streakDays,
          netDelta,
          avgCompletionRate,
        }))
        .sort((a, b) => b.netDelta - a.netDelta);
      await writeJson(COLLECTIONS_KEY, stats);
      return stats;
    } catch {
      // Fall back to the last list.
    }
  }
  return readJson<CollectionStat[]>(COLLECTIONS_KEY);
}

/** The device's dark mode and wallpaper color, read natively at draw time. */
export function readDeviceLook(withSeed: boolean): DeviceLook {
  // APKs before 1.1.14 can't read the system setting; Appearance follows the app's theme there.
  const systemDark = WallpaperColors.isSystemDark() ?? Appearance.getColorScheme() === 'dark';
  const swatches = withSeed ? WallpaperColors.getColors() : null;
  return {
    systemDark,
    seed: swatches ? seedFrom([swatches.primary, swatches.secondary, swatches.tertiary]) : null,
  };
}

export async function readWidgetConfig(widgetId: number): Promise<WidgetConfig> {
  return parseWidgetConfig(await readJson<unknown>(widgetConfigKey(widgetId)));
}

export async function saveWidgetConfig(widgetId: number, config: WidgetConfig): Promise<void> {
  await writeJson(widgetConfigKey(widgetId), config);
}

export async function removeWidgetConfig(widgetId: number): Promise<void> {
  await removeKeys(widgetConfigKey(widgetId));
}
