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

/** Tile size in a dense city (measured 130–240 KB), so the estimate is an upper one and a download rarely hits the limit. */
const CITY_TILE_BYTES = 200_000;
/** Style, sprite and every glyph range of three fonts, which MapLibre always stores with an area (measured). */
const BASE_STYLE_OVERHEAD_BYTES = 16 * 1024 * 1024;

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

/** The most a download is likely to take, in bytes. */
export function estimateDownloadBytes(tileCount: number): number {
  if (tileCount <= 0) return 0;
  return BASE_STYLE_OVERHEAD_BYTES + tileCount * CITY_TILE_BYTES;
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

export interface TileJsonLike {
  tiles?: unknown;
  minzoom?: unknown;
  maxzoom?: unknown;
  bounds?: unknown;
  attribution?: unknown;
}

/**
 * Inlines a fetched TileJSON's dated `tiles` URLs directly into the style's
 * `openmaptiles` vector source (removing its remote `url`).
 *
 * OpenFreeMap's `/planet` TileJSON rotates weekly to a new dated path
 * (`.../planet/YYYYMMDD_HHMMSS_pt/{z}/{x}/{y}.pbf`). Pinning the exact `tiles`
 * URLs into both cached light and dark styles ensures saved offline areas keep
 * loading from MapLibre's local tile cache even after a weekly server update.
 */
export function pinTileJsonInStyle(
  styleObj: Record<string, unknown>,
  tileJson: TileJsonLike | null | undefined,
): Record<string, unknown> {
  if (!tileJson || !Array.isArray(tileJson.tiles) || tileJson.tiles.length === 0) {
    return styleObj;
  }
  const tiles = tileJson.tiles.filter((t): t is string => typeof t === 'string' && t.length > 0);
  if (tiles.length === 0) return styleObj;

  const sources = styleObj.sources;
  if (!sources || typeof sources !== 'object') return styleObj;
  const sourcesRec = sources as Record<string, unknown>;
  const omt = sourcesRec.openmaptiles;
  if (!omt || typeof omt !== 'object') return styleObj;

  const nextOmt: Record<string, unknown> = { ...(omt as Record<string, unknown>) };
  delete nextOmt.url;
  nextOmt.tiles = tiles;
  if (typeof tileJson.minzoom === 'number') nextOmt.minzoom = tileJson.minzoom;
  if (typeof tileJson.maxzoom === 'number') nextOmt.maxzoom = tileJson.maxzoom;
  if (Array.isArray(tileJson.bounds)) nextOmt.bounds = tileJson.bounds;
  if (typeof tileJson.attribution === 'string') nextOmt.attribution = tileJson.attribution;

  return {
    ...styleObj,
    sources: {
      ...sourcesRec,
      openmaptiles: nextOmt,
    },
  };
}

/**
 * Extracts all literal `text-font` stacks declared in a MapLibre style JSON.
 * Used to verify that dark-mode fonts are a subset of the light-mode style
 * downloaded by OfflineManager (so offline dark mode needs no extra downloads).
 */
export function collectStyleFontStacks(styleObj: Record<string, unknown>): string[] {
  const stacks = new Set<string>();
  const layers = Array.isArray(styleObj.layers) ? styleObj.layers : [];
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    const layout = (layer as { layout?: unknown }).layout;
    if (!layout || typeof layout !== 'object') continue;
    const font = (layout as { 'text-font'?: unknown })['text-font'];
    if (Array.isArray(font) && font.length > 0 && font.every((f) => typeof f === 'string')) {
      stacks.add(font.join(','));
    }
  }
  return [...stacks].sort();
}

/** The layers of a style that draw map tiles: without the plain background and without our own route. */
export function tileLayerIds(styleJson: string): string[] {
  try {
    const { layers } = JSON.parse(styleJson) as { layers?: Array<{ id?: unknown; source?: unknown }> };
    return (layers ?? []).flatMap(({ id, source }) => (typeof id === 'string' && typeof source === 'string' ? [id] : []));
  } catch {
    return [];
  }
}
