/**
 * Manages cached OpenFreeMap light & enhanced dark style JSONs on disk so both
 * light and dark modes work offline using MapLibre's single shared tile cache
 * (zero duplicate tile downloads), configures the app User-Agent header, and
 * looks up OpenFreeMap's real maxzoom from its TileJSON.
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
} from './offlineMath';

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

async function fetchStyleJson(mode: 'light' | 'dark', timeoutMs = 4_500): Promise<string | null> {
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
    const finalJson = mode === 'dark' ? enhanceDarkMapStyle(json as Record<string, unknown>) : json;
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
 * 2. Persisted on-disk style (so offline restarts work immediately in both light & dark)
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
    if (!options?.preferFresh) {
      const disk = await readCachedStyle(mode);
      if (disk) {
        memoryCache[mode] = disk;
        // Refresh in background when online without blocking the map.
        void fetchStyleJson(mode).catch(() => {});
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

/** Ensures both light and enhanced dark styles are cached on disk alongside an offline area. */
export async function cacheBothMapStyles(): Promise<void> {
  ensureMapLibreUserAgent();
  await Promise.all([fetchStyleJson('light', 6_000), fetchStyleJson('dark', 6_000)]);
}

/** Looks up the real maxzoom from OpenFreeMap's TileJSON, falling back to 14 if offline. */
export async function fetchOpenFreeMapMaxZoom(): Promise<number> {
  if (cachedMaxZoom !== null) return cachedMaxZoom;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 4_000);
  try {
    const res = await fetch(OPENFREEMAP_PLANET_TILEJSON, {
      signal: abort.signal,
      headers: { 'User-Agent': OPENFREEMAP_USER_AGENT },
    });
    if (!res.ok) return OPENFREEMAP_DEFAULT_MAX_ZOOM;
    const json = (await res.json()) as unknown;
    cachedMaxZoom = parseTileJsonMaxZoom(json);
    return cachedMaxZoom;
  } catch {
    return OPENFREEMAP_DEFAULT_MAX_ZOOM;
  } finally {
    clearTimeout(timer);
  }
}
