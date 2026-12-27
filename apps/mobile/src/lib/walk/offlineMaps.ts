/**
 * Singleton manager for MapLibre offline map areas on Android.
 * Survives leaving the Offline Maps screen, enforces OpenFreeMap's 3,000-tile
 * and 50 MB limits, pins both light & enhanced dark style JSONs to the
 * downloaded TileJSON version so weekly server rotations never blank out saved
 * areas, and cleans up ONLY packs explicitly recorded as interrupted mid-download.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { OfflineManager, OfflinePackDownloadState } from '@maplibre/maplibre-react-native';
import type { OfflinePack, OfflinePackError, OfflinePackStatus } from '@maplibre/maplibre-react-native';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import {
  OPENFREEMAP_LIGHT,
  cacheBothMapStyles,
  clearPinnedMapStyles,
  ensureMapLibreUserAgent,
  fetchOpenFreeMapMaxZoom,
} from './mapStyles';
import {
  OPENFREEMAP_DEFAULT_MAX_ZOOM,
  OPENFREEMAP_MAX_BYTES,
  validateOfflineSelection,
} from './offlineMath';
import type { GeoBounds } from './offlineMath';

const IN_PROGRESS_KEY = 'pg.walkOfflineInProgress';
const COMPLETED_KEY = 'pg.walkOfflineCompleted';

interface CompletedRecord {
  sizeBytes: number;
  tileCount: number;
}

export interface SavedOfflineArea {
  name: string;
  label: string;
  savedAt: number;
  sizeBytes: number;
  tileCount: number;
  minZoom: number;
  maxZoom: number;
  bounds: GeoBounds | null;
}

export interface ActiveOfflineDownload {
  name: string;
  label: string;
  percentage: number;
  completedBytes: number;
  completedTiles: number;
  requiredResources: number;
  updating: boolean;
}

export interface OfflineMapsSnapshot {
  areas: readonly SavedOfflineArea[];
  active: ActiveOfflineDownload | null;
  maxZoom: number;
  loading: boolean;
  error: string | null;
}

const listeners = new Set<() => void>();
let snapshot: OfflineMapsSnapshot = {
  areas: [],
  active: null,
  maxZoom: OPENFREEMAP_DEFAULT_MAX_ZOOM,
  loading: false,
  error: null,
};

function publish(patch: Partial<OfflineMapsSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

export function useOfflineMapsStore(): OfflineMapsSnapshot {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot,
  );
}

async function readInProgressNames(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(IN_PROGRESS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

async function writeInProgressNames(names: Set<string>): Promise<void> {
  try {
    await AsyncStorage.setItem(IN_PROGRESS_KEY, JSON.stringify([...names]));
  } catch {
    // Best effort.
  }
}

async function markInProgress(name: string, active: boolean): Promise<void> {
  const names = await readInProgressNames();
  if (active) names.add(name);
  else names.delete(name);
  await writeInProgressNames(names);
}

async function readCompletedMap(): Promise<Record<string, CompletedRecord>> {
  try {
    const raw = await AsyncStorage.getItem(COMPLETED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CompletedRecord>) : {};
  } catch {
    return {};
  }
}

async function saveCompletedRecord(name: string, rec: CompletedRecord | null): Promise<void> {
  const map = await readCompletedMap();
  if (rec) map[name] = rec;
  else delete map[name];
  try {
    await AsyncStorage.setItem(COMPLETED_KEY, JSON.stringify(map));
  } catch {
    // Best effort.
  }
}

function isCompleteState(state: number | string | undefined): boolean {
  return state === OfflinePackDownloadState.Complete || state === 2 || state === 'complete';
}

function mapOfflineErrorMessage(err: OfflinePackError | Error | unknown): string {
  const msg =
    err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : String(err ?? '');
  if (/enospc|no space|full|sqlite_full|disk/i.test(msg)) {
    return 'Storage is full. Free space to download.';
  }
  return 'Connection lost. Try again when online.';
}

function formatAreaLabel(nowMs: number, existingLabels: readonly string[]): string {
  const base = new Date(nowMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (!existingLabels.includes(base)) return base;
  for (let n = 2; n < 50; n++) {
    const candidate = `${base} · ${n}`;
    if (!existingLabels.includes(candidate)) return candidate;
  }
  return `${base} · ${nowMs % 1000}`;
}

export async function refreshOfflineAreas(): Promise<void> {
  if (Platform.OS !== 'android') return;
  ensureMapLibreUserAgent();
  publish({ loading: true });
  try {
    const [packs, realMaxZoom, inProgress, completedMap] = await Promise.all([
      OfflineManager.getPacks().catch(() => [] as OfflinePack[]),
      fetchOpenFreeMapMaxZoom(),
      readInProgressNames(),
      readCompletedMap(),
    ]);
    const activeName = snapshot.active?.name ?? null;
    const saved: SavedOfflineArea[] = [];
    let inProgressDirty = false;

    for (const pack of packs) {
      const name = pack.name;
      if (!name || name === activeName) continue;

      let status: OfflinePackStatus | null = null;
      try {
        status = await pack.status();
      } catch {
        // Never delete a pack just because status() threw (e.g. offline/inactive after restart).
        status = null;
      }

      const knownComplete = Boolean(completedMap[name]);
      const statusComplete = status !== null && (isCompleteState(status.state) || (status.percentage ?? 0) >= 100);

      // Delete ONLY packs we explicitly recorded as mid-download and never completed.
      if (inProgress.has(name) && !knownComplete && !statusComplete) {
        try {
          await OfflineManager.deletePack(name);
        } catch {
          // Best effort cleanup of abandoned download.
        }
        inProgress.delete(name);
        inProgressDirty = true;
        continue;
      }

      if (inProgress.has(name) && (knownComplete || statusComplete)) {
        inProgress.delete(name);
        inProgressDirty = true;
      }

      const meta = (pack.metadata ?? {}) as Record<string, unknown>;
      const savedAt = typeof meta.savedAt === 'number' ? meta.savedAt : Date.now();
      const label =
        typeof meta.label === 'string' && meta.label.trim()
          ? meta.label
          : formatAreaLabel(savedAt, saved.map((a) => a.label));
      const fallbackRec = completedMap[name];
      const sizeBytes =
        (status && (status.completedResourceSize || status.completedTileSize)) ||
        fallbackRec?.sizeBytes ||
        0;
      const tileCount =
        (status && (status.completedTileCount || status.completedResourceCount)) ||
        fallbackRec?.tileCount ||
        0;

      if (statusComplete && !knownComplete) {
        await saveCompletedRecord(name, { sizeBytes, tileCount });
      }

      saved.push({
        name,
        label,
        savedAt,
        sizeBytes,
        tileCount,
        minZoom: typeof meta.minZoom === 'number' ? meta.minZoom : 0,
        maxZoom: typeof meta.maxZoom === 'number' ? meta.maxZoom : realMaxZoom,
        bounds: (meta.bounds as GeoBounds | undefined) ?? null,
      });
    }

    if (inProgressDirty) {
      await writeInProgressNames(inProgress);
    }
    if (saved.length === 0 && !snapshot.active) {
      await clearPinnedMapStyles();
    }
    saved.sort((a, b) => b.savedAt - a.savedAt);
    publish({ areas: saved, maxZoom: realMaxZoom, loading: false });
  } catch {
    publish({ loading: false });
  }
}

export async function cancelOfflineDownload(errorMessage?: string): Promise<void> {
  const current = snapshot.active;
  publish({ active: null, error: errorMessage ?? null });
  if (!current) return;
  try {
    OfflineManager.unsubscribe(current.name);
  } catch {
    // Ignore if already unsubscribed.
  }
  await markInProgress(current.name, false);
  if (!current.updating) {
    try {
      await OfflineManager.deletePack(current.name);
    } catch {
      // Pack may not have finished registering.
    }
    await saveCompletedRecord(current.name, null);
  }
  await refreshOfflineAreas();
}

export async function startOfflineDownload(bounds: GeoBounds): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (snapshot.active) return false;
  ensureMapLibreUserAgent();

  const maxZoom = await fetchOpenFreeMapMaxZoom();
  const check = validateOfflineSelection(bounds, 0, maxZoom);
  if (!check.ok) {
    publish({ error: check.reason ?? 'Zoom in to save a smaller area' });
    return false;
  }

  const nowMs = Date.now();
  const name = `pg_area_${nowMs}`;
  const label = formatAreaLabel(
    nowMs,
    snapshot.areas.map((a) => a.label),
  );

  publish({
    error: null,
    active: {
      name,
      label,
      percentage: 0,
      completedBytes: 0,
      completedTiles: 0,
      requiredResources: check.tileCount,
      updating: false,
    },
  });

  await markInProgress(name, true);
  // Pin both light and enhanced dark styles to the exact current TileJSON before downloading tiles.
  await cacheBothMapStyles().catch(() => {});

  const onProgress = (_pack: OfflinePack, status: OfflinePackStatus) => {
    const active = snapshot.active;
    if (!active || active.name !== name) return;

    const bytes = status.completedResourceSize ?? status.completedTileSize ?? 0;
    if (bytes > OPENFREEMAP_MAX_BYTES) {
      void cancelOfflineDownload('Area exceeded 50 MB. Zoom in for a smaller area.');
      return;
    }

    const tiles = status.completedTileCount ?? status.completedResourceCount ?? 0;
    const pct = Math.max(0, Math.min(100, Math.round(status.percentage ?? 0)));
    if (isCompleteState(status.state) || pct >= 100) {
      try {
        OfflineManager.unsubscribe(name);
      } catch {
        // Ignore.
      }
      void markInProgress(name, false);
      void saveCompletedRecord(name, { sizeBytes: bytes, tileCount: tiles }).then(() => {
        publish({ active: null, error: null });
        void refreshOfflineAreas();
      });
      return;
    }

    publish({
      active: {
        ...active,
        percentage: pct,
        completedBytes: bytes,
        completedTiles: tiles,
        requiredResources: status.requiredResourceCount || active.requiredResources,
      },
    });
  };

  const onError = (_pack: OfflinePack, err: OfflinePackError) => {
    if (snapshot.active?.name !== name) return;
    void cancelOfflineDownload(mapOfflineErrorMessage(err));
  };

  try {
    await OfflineManager.createPack(
      {
        name,
        styleURL: OPENFREEMAP_LIGHT,
        minZoom: 0,
        maxZoom,
        bounds: [
          [bounds.east, bounds.north],
          [bounds.west, bounds.south],
        ],
        metadata: {
          label,
          savedAt: nowMs,
          minZoom: 0,
          maxZoom,
          bounds,
        },
      },
      onProgress,
      onError,
    );
    return true;
  } catch (err) {
    await cancelOfflineDownload(mapOfflineErrorMessage(err));
    return false;
  }
}

export async function updateOfflineArea(area: SavedOfflineArea): Promise<void> {
  if (Platform.OS !== 'android' || snapshot.active) return;
  ensureMapLibreUserAgent();
  publish({
    error: null,
    active: {
      name: area.name,
      label: area.label,
      percentage: 0,
      completedBytes: area.sizeBytes,
      completedTiles: area.tileCount,
      requiredResources: area.tileCount,
      updating: true,
    },
  });
  try {
    await cacheBothMapStyles();
    await OfflineManager.invalidatePack(area.name);
    publish({ active: null, error: null });
    await refreshOfflineAreas();
  } catch (err) {
    publish({ active: null, error: mapOfflineErrorMessage(err) });
  }
}

export async function deleteOfflineArea(name: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    OfflineManager.unsubscribe(name);
  } catch {
    // Ignore.
  }
  await markInProgress(name, false);
  await saveCompletedRecord(name, null);
  try {
    await OfflineManager.deletePack(name);
  } catch {
    // Ignore if already removed.
  }
  await refreshOfflineAreas();
}

export function clearOfflineMapsError(): void {
  if (snapshot.error) publish({ error: null });
}
