/**
 * The map in the theme's colors. Only how the tiles are painted changes: the source, its tiles, its
 * fonts and its credit stay as they are, so a map saved for offline use is painted the same way.
 * Free of React Native, so it runs under `node --test`.
 */
import type { HexColor, Palette, ThemeMode } from '../palette.ts';
import { mix } from '../tint.ts';

export interface MapLook {
  land: HexColor;
  /** Houses, and land that is built up. */
  built: HexColor;
  park: HexColor;
  water: HexColor;
  /** Small streets, large ones, and the edge around large ones. */
  street: HexColor;
  avenue: HexColor;
  edge: HexColor;
  path: HexColor;
  words: HexColor;
  halo: HexColor;
  /** The walk, what lies under it, and the part of it that is new. */
  trail: HexColor;
  under: HexColor;
  fresh: HexColor;
}

export function mapLook(mode: ThemeMode, { canvas, stage, primary, ink, ink2 }: Palette): MapLook {
  if (mode === 'dark') {
    const land = mix(canvas, stage, 0.35);
    return {
      land, built: mix(land, primary, 0.05), park: mix(land, primary, 0.1), water: mix(stage, primary, 0.06),
      // Brighter than on the board, as bright as the streets were: this map is read outdoors.
      street: mix(land, primary, 0.28), avenue: mix(land, primary, 0.44), edge: mix(land, '#000000', 0.4), path: mix(land, primary, 0.22),
      words: ink2, halo: land, trail: mix(primary, stage, 0.18), under: stage, fresh: '#FFFFFF',
    };
  }
  const land = mix(canvas, primary, 0.1);
  return {
    land, built: mix(land, primary, 0.06), park: mix(land, primary, 0.12), water: mix(land, primary, 0.26),
    street: '#FFFFFF', avenue: '#FFFFFF', edge: mix(land, primary, 0.3), path: mix(land, '#FFFFFF', 0.7),
    words: mix(ink2, ink, 0.3), halo: land, trail: mix(primary, canvas, 0.22), under: stage, fresh: mix(primary, '#000000', 0.55),
  };
}

interface Layer {
  id?: string;
  type?: string;
  'source-layer'?: string;
  paint?: Record<string, unknown>;
  [key: string]: unknown;
}

const WATER = /water|ocean|river|lake/;
const GREEN = /park|wood|forest|grass|green|garden|pitch|meadow/;

/** New paint for one layer, or null to leave it as it is. */
function paintOf({ id = '', type, 'source-layer': from = '' }: Layer, look: MapLook): Record<string, unknown> | null {
  const name = `${id} ${from}`.toLowerCase();
  if (type === 'background') return { 'background-color': look.land };
  if (type === 'symbol') return { 'text-color': look.words, 'text-halo-color': look.halo, 'text-halo-width': 1.6 };
  if (WATER.test(name)) return type === 'fill' ? { 'fill-color': look.water } : { 'line-color': look.water };
  if (type === 'fill') {
    if (name.includes('building')) return { 'fill-color': look.built, 'fill-outline-color': look.edge };
    if (GREEN.test(name)) return { 'fill-color': look.park };
    if (/pier/.test(name)) return { 'fill-color': look.land };
    return { 'fill-color': look.built };
  }
  if (type !== 'line') return null;
  if (name.includes('boundary')) return { 'line-color': look.edge };
  if (/casing|outline/.test(name)) return { 'line-color': look.edge };
  if (/pier/.test(name)) return { 'line-color': look.land };
  if (/dashline/.test(name)) return { 'line-color': look.land };
  if (/rail|aeroway/.test(name)) return { 'line-color': look.edge };
  if (/path|footway|pedestrian/.test(name)) return { 'line-color': look.path };
  if (/motorway|trunk|primary|major|secondary|tertiary/.test(name)) return { 'line-color': look.avenue };
  return { 'line-color': look.street };
}

let last: { style: string; look: string; painted: string } | null = null;

/** The same style in these colors. A style that cannot be read stays as it is. */
export function paintMap(style: string, look: MapLook): string {
  const key = Object.values(look).join();
  // A style is large, and the same one is asked for again on every page with a map.
  if (last?.style === style && last.look === key) return last.painted;
  let painted = style;
  try {
    const whole = JSON.parse(style) as { layers?: Layer[] };
    if (Array.isArray(whole.layers)) {
      const layers = whole.layers.map((layer) => {
        const paint = paintOf(layer, look);
        return paint ? { ...layer, paint: { ...layer.paint, ...paint } } : layer;
      });
      painted = JSON.stringify({ ...whole, layers });
    }
  } catch {
    // Drawn as it came.
  }
  last = { style, look: key, painted };
  return painted;
}
