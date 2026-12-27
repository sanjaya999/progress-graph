/**
 * Pure OpenFreeMap offline math, ToS limits, and built-in fallback map style.
 * Zero React Native or Expo imports so every rule is unit-tested in Node.
 *
 * OpenFreeMap Terms of Service ("Offline Downloads", https://openfreemap.org/tos/):
 * - At most 3,000 tiles and 50 MB per download.
 * - MapLibre's default offline downloader only, started by the user.
 * - User-Agent header identifying the app.
 */

export const OPENFREEMAP_MAX_TILES = 3_000;
export const OPENFREEMAP_MAX_BYTES = 50 * 1024 * 1024;
export const OPENFREEMAP_DEFAULT_MAX_ZOOM = 14;
export const OPENFREEMAP_RASTER_MAX_ZOOM = 6;
export const OPENFREEMAP_PLANET_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_USER_AGENT = 'ProgressGraph/1.7 (Android)';

/** Average compressed vector tile size used for pre-download estimates (bytes). */
const AVG_VECTOR_TILE_BYTES = 18_000;
/** Shared style, sprite, and glyph overhead (bytes). */
const BASE_STYLE_OVERHEAD_BYTES = 2 * 1024 * 1024;

export interface GeoBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface OfflineSelectionCheck {
  ok: boolean;
  tileCount: number;
  estimatedBytes: number;
  reason?: string;
}

function clampLat(lat: number): number {
  return Math.max(-85.05112878, Math.min(85.05112878, lat));
}

/** Converts (lng, lat) to Slippy Map tile indices (x, y) at integer zoom `z`. */
export function lonLatToTile(lng: number, lat: number, zoom: number): { x: number; y: number } {
  const z = Math.max(0, Math.floor(zoom));
  const n = 2 ** z;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)));
  const latRad = (clampLat(lat) * Math.PI) / 180;
  const yRaw = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  const y = Math.max(0, Math.min(n - 1, yRaw));
  return { x, y };
}

/**
 * Counts all tiles MapLibre will fetch for `bounds` from `minZoom` to `maxZoom`,
 * including both OpenFreeMap's `openmaptiles` vector source (`minZoom..maxZoom`)
 * and `ne2_shaded` shaded-relief raster source (`minZoom..min(6, maxZoom)`).
 */
export function countTilesForBounds(bounds: GeoBounds, minZoom: number, maxZoom: number): number {
  if (bounds.north <= bounds.south || bounds.east <= bounds.west) return 0;
  const zMin = Math.max(0, Math.floor(minZoom));
  const zMax = Math.max(zMin, Math.floor(maxZoom));
  let total = 0;

  for (let z = zMin; z <= zMax; z++) {
    const nw = lonLatToTile(bounds.west, bounds.north, z);
    const se = lonLatToTile(bounds.east, bounds.south, z);
    const tilesAtZ = (Math.abs(se.x - nw.x) + 1) * (Math.abs(se.y - nw.y) + 1);
    // Vector source + ne2_shaded raster source (exists up to z6 in OpenFreeMap styles).
    total += z <= OPENFREEMAP_RASTER_MAX_ZOOM ? tilesAtZ * 2 : tilesAtZ;
  }
  return total;
}

/** Conservative download size estimate in bytes. */
export function estimateDownloadBytes(tileCount: number): number {
  if (tileCount <= 0) return 0;
  return BASE_STYLE_OVERHEAD_BYTES + tileCount * AVG_VECTOR_TILE_BYTES;
}

/** Checks a chosen bounding box against OpenFreeMap's 3,000-tile and 50 MB limits. */
export function validateOfflineSelection(
  bounds: GeoBounds,
  minZoom: number,
  maxZoom: number,
): OfflineSelectionCheck {
  const tileCount = countTilesForBounds(bounds, minZoom, maxZoom);
  const estimatedBytes = estimateDownloadBytes(tileCount);
  if (tileCount === 0) {
    return { ok: false, tileCount, estimatedBytes, reason: 'Move the map to pick an area' };
  }
  if (tileCount > OPENFREEMAP_MAX_TILES || estimatedBytes > OPENFREEMAP_MAX_BYTES) {
    return {
      ok: false,
      tileCount,
      estimatedBytes,
      reason: 'Zoom in to save a smaller area',
    };
  }
  return { ok: true, tileCount, estimatedBytes };
}

/** Formats bytes cleanly for short UI labels (e.g. "12 MB", "450 KB"). */
export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

/**
 * Parses `maxzoom` from OpenFreeMap's TileJSON response, clamping to a sane range
 * and falling back to `OPENFREEMAP_DEFAULT_MAX_ZOOM` (14) if unavailable.
 */
export function parseTileJsonMaxZoom(raw: unknown): number {
  if (raw && typeof raw === 'object' && 'maxzoom' in raw) {
    const val = (raw as { maxzoom?: unknown }).maxzoom;
    if (typeof val === 'number' && Number.isInteger(val) && val >= 8 && val <= 16) {
      return val;
    }
  }
  return OPENFREEMAP_DEFAULT_MAX_ZOOM;
}

/**
 * Built-in empty MapLibre v8 style used when offline with no saved map area.
 * Renders the route polyline, start/end markers, and current position dot on a
 * plain canvas without needing any network tiles or style URL.
 */
export function buildFallbackMapStyle(dark: boolean): string {
  return JSON.stringify({
    version: 8,
    name: dark ? 'Progress Graph Plain Dark' : 'Progress Graph Plain Light',
    sources: {},
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': dark ? '#121212' : '#F4F4F5',
        },
      },
    ],
  });
}
