/**
 * Manages cached OpenFreeMap light & enhanced dark style JSONs on disk so both
 * light and dark modes work offline using MapLibre's single shared tile cache
 * (zero duplicate tile downloads), pins the dated TileJSON tile URLs when an
 * offline area is saved so weekly OpenFreeMap updates never blank out saved
 * areas, configures the app User-Agent header, and looks up real maxzoom.
 */
import { addCustomHeader } from '@maplibre/maplibre-react-native';
import * as FileSystem from 'expo-file-system';

import { enhanceDarkMapStyle } from './mapStyle';
import {
  OPENFREEMAP_DEFAULT_MAX_ZOOM,
  OPENFREEMAP_PLANET_TILEJSON,
  OPENFREEMAP_USER_AGENT,
  buildFallbackMapStyle,
  parseTileJsonMaxZoom,
  pinTileJsonInStyle,
} from './offlineMath';
import type { TileJsonLike } from './offlineMath';

export const OPENFREEMAP_LIGHT = 'https://tiles.openfreemap.org/styles/positron';
export const OPENFREEMAP_DARK = 'https://tiles.openfreemap.org/styles/dark';

let userAgentConfigured = false;
const memoryCache: Partial<Record<'light' | 'dark', string>> = {};
const inflight: Partial<Record<'light' | 'dark', Promise<{ style: string; isFallback: boolean }>>> = {};
let cachedMaxZoom: number | null = null;

/** Registers our identifying User-Agent header on MapLibre's native HTTP client once. */
export function ensureMapLibreUserAgent(): void {
  if (userAgentConfigured) return;
  userAgentConfigured = true;
  try {
    addCustomHeader('User-Agent', OPENFREEMAP_USER_AGENT);
  } catch {
    // Ignore on platforms where native MapLibre module is absent.
  }
}

function styleDir(): string | null {
  const base = FileSystem.documentDirectory;
  return base ? `${base}walk_map_styles/` : null;
}

function styleFile(mode: 'light' | 'dark'): string | null {
  const dir = styleDir();
  return dir ? `${dir}${mode}.json` : null;
}

function pinnedMarkerFile(): string | null {
  const dir = styleDir();
  return dir ? `${dir}pinned.flag` : null;
}

export async function isStylePinned(): Promise<boolean> {
  const path = pinnedMarkerFile();
  if (!path) return false;
  try {
    const info = await FileSystem.getInfoAsync(path);
    return info.exists;
  } catch {
    return false;
  }
}

async function setStylePinned(pinned: boolean): Promise<void> {
  const dir = styleDir();
  const path = pinnedMarkerFile();
  if (!dir || !path) return;
  try {
    if (pinned) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      await FileSystem.writeAsStringAsync(path, '1', { encoding: FileSystem.EncodingType.UTF8 });
    } else {
      await FileSystem.deleteAsync(path, { idempotent: true });
    }
  } catch {
    // Best effort.
  }
}

/** Releases the offline TileJSON pin once all saved areas are deleted. */
export async function clearPinnedMapStyles(): Promise<void> {
  await setStylePinned(false);
}

async function readCachedStyle(mode: 'light' | 'dark'): Promise<string | null> {
  const path = styleFile(mode);
  if (!path) return null;
  try {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    const text = await FileSystem.readAsStringAsync(path, { encoding: FileSystem.EncodingType.UTF8 });
    return text.startsWith('{') ? text : null;
  } catch {
    return null;
  }
}

async function writeCachedStyle(mode: 'light' | 'dark', jsonText: string): Promise<void> {
  const dir = styleDir();
  const path = styleFile(mode);
  if (!dir || !path) return;
  try {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    await FileSystem.writeAsStringAsync(path, jsonText, { encoding: FileSystem.EncodingType.UTF8 });
  } catch {
    // Best effort; in-memory style still renders.
  }
}

export async function fetchOpenFreeMapTileJson(timeoutMs = 4_500): Promise<TileJsonLike | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetch(OPENFREEMAP_PLANET_TILEJSON, {
      signal: abort.signal,
      headers: { 'User-Agent': OPENFREEMAP_USER_AGENT },
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as TileJsonLike;
    cachedMaxZoom = parseTileJsonMaxZoom(raw);
    return raw;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether the map server answers now. Any answer counts, and a stored copy does not. */
export async function isMapServerReachable(timeoutMs = 4_000): Promise<boolean> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    await fetch(OPENFREEMAP_PLANET_TILEJSON, {
      signal: abort.signal,
      headers: { 'User-Agent': OPENFREEMAP_USER_AGENT, 'Cache-Control': 'no-cache' },
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStyleJson(
  mode: 'light' | 'dark',
  timeoutMs = 4_500,
  pinTileJson?: TileJsonLike | null,
): Promise<string | null> {
  const url = mode === 'dark' ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: abort.signal,
      headers: { 'User-Agent': OPENFREEMAP_USER_AGENT },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    if (!json || typeof json !== 'object') return null;
    const themed = mode === 'dark' ? enhanceDarkMapStyle(json as Record<string, unknown>) : (json as Record<string, unknown>);
    const finalJson = pinTileJson ? pinTileJsonInStyle(themed, pinTileJson) : themed;
    const serialized = JSON.stringify(finalJson);
    memoryCache[mode] = serialized;
    await writeCachedStyle(mode, serialized);
    return serialized;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Loads the style JSON for `mode`:
 * 1. In-memory cache
 * 2. Persisted on-disk style (when pinned for offline areas, never overwritten in background)
 * 3. Live fetch from OpenFreeMap (cached to disk)
 * 4. Built-in plain fallback style (`isFallback: true`) so routes always render without a map.
 */
export async function loadMapStyle(
  mode: 'light' | 'dark',
  options?: { preferFresh?: boolean },
): Promise<{ style: string; isFallback: boolean }> {
  ensureMapLibreUserAgent();
  if (!options?.preferFresh && memoryCache[mode]) {
    return { style: memoryCache[mode]!, isFallback: false };
  }
  const existing = inflight[mode];
  if (existing && !options?.preferFresh) return existing;

  const task = (async (): Promise<{ style: string; isFallback: boolean }> => {
    const pinned = await isStylePinned();
    if (!options?.preferFresh || pinned) {
      const disk = await readCachedStyle(mode);
      if (disk) {
        memoryCache[mode] = disk;
        // Only refresh online styles in background when no offline area is pinned to a dated tile version.
        if (!pinned) {
          void fetchStyleJson(mode).catch(() => {});
        }
        return { style: disk, isFallback: false };
      }
    }
    const fetched = await fetchStyleJson(mode);
    if (fetched) return { style: fetched, isFallback: false };

    const diskFallback = await readCachedStyle(mode);
    if (diskFallback) {
      memoryCache[mode] = diskFallback;
      return { style: diskFallback, isFallback: false };
    }
    return { style: buildFallbackMapStyle(mode === 'dark'), isFallback: true };
  })().finally(() => {
    inflight[mode] = undefined;
  });

  inflight[mode] = task;
  return task;
}

/**
 * Fetches OpenFreeMap's current TileJSON once and caches both light and
 * enhanced dark styles pinned to that exact dated tile URL, so offline areas
 * stay valid across weekly OpenFreeMap updates.
 *
 * Call it for the first area only. MapLibre builds every later area from the
 * TileJSON it stored with the first one, whatever its age, so a newer pin would
 * leave all of them blank offline. False when anything could not be fetched.
 */
export async function cacheBothMapStyles(): Promise<boolean> {
  ensureMapLibreUserAgent();
  const tileJson = await fetchOpenFreeMapTileJson(6_000);
  const [light, dark] = await Promise.all([
    fetchStyleJson('light', 6_000, tileJson),
    fetchStyleJson('dark', 6_000, tileJson),
  ]);
  if (!tileJson || !light || !dark) return false;
  await setStylePinned(true);
  return isStylePinned();
}

/** Looks up the real maxzoom from OpenFreeMap's TileJSON, falling back to 14 if offline. */
export async function fetchOpenFreeMapMaxZoom(): Promise<number> {
  if (cachedMaxZoom !== null) return cachedMaxZoom;
  const tileJson = await fetchOpenFreeMapTileJson(3_500);
  if (tileJson) return cachedMaxZoom ?? OPENFREEMAP_DEFAULT_MAX_ZOOM;
  return OPENFREEMAP_DEFAULT_MAX_ZOOM;
}
