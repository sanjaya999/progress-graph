import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MATERIAL_PALETTES, PALETTES, paletteFromSeed } from '../palette.ts';
import type { HexColor, Palette, ThemeMode } from '../palette.ts';
import { mapLook, paintMap } from '../walk/mapLook.ts';
import { buildFallbackMapStyle, tileLayerIds } from '../walk/offlineMath.ts';

const light = (hex: HexColor) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: HexColor, b: HexColor) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

const THEMES: Array<[string, ThemeMode, Palette]> = (['light', 'dark'] as const).flatMap((mode) => [
  [`plain ${mode}`, mode, PALETTES[mode]],
  [`Material You ${mode}`, mode, MATERIAL_PALETTES[mode]],
  ...(['#5B7FD0', '#3F7D5C', '#B3574F', '#C9A227', '#808080'] as const).map((seed): [string, ThemeMode, Palette] => [`${seed} ${mode}`, mode, paletteFromSeed(mode, seed)]),
]);

for (const [name, mode, palette] of THEMES) {
  test(`streets, words and the walk can be read on the map: ${name}`, () => {
    const look = mapLook(mode, palette);
    // What the map had before: 1.18 for small streets in light mode, 2.3 in dark.
    assert.ok(contrast(look.street, look.land) >= (mode === 'dark' ? 1.9 : 1.18), `streets ${contrast(look.street, look.land).toFixed(2)}`);
    assert.ok(contrast(look.avenue, look.land) >= (mode === 'dark' ? 2.8 : 1.18), `avenues ${contrast(look.avenue, look.land).toFixed(2)}`);
    assert.ok(contrast(look.avenue, look.edge) >= 1.5, `edge ${contrast(look.avenue, look.edge).toFixed(2)}`);
    assert.ok(contrast(look.words, look.land) >= 4.5, `words ${contrast(look.words, look.land).toFixed(2)}`);
    assert.ok(contrast(look.trail, look.land) >= 3, `walk ${contrast(look.trail, look.land).toFixed(2)}`);
    assert.ok(contrast(look.trail, look.street) >= 2, `walk on a street ${contrast(look.trail, look.street).toFixed(2)}`);
    assert.ok(contrast(look.fresh, look.land) >= 4.5, `new part ${contrast(look.fresh, look.land).toFixed(2)}`);
    assert.ok(contrast(look.water, look.land) >= 1.08, `water ${contrast(look.water, look.land).toFixed(2)}`);
  });
}

const STYLE = JSON.stringify({
  version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sprite: 'x',
  sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': 'rgb(1,2,3)' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', filter: ['==', 'a', 'b'], paint: { 'fill-color': 'red', 'fill-opacity': 0.4 } },
    { id: 'highway_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', layout: { 'line-cap': 'round' }, paint: { 'line-color': 'red', 'line-width': 3 } },
    { id: 'highway_major_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': 'red' } },
    { id: 'highway_motorway_inner', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 5, '#000'] } },
    { id: 'waterway_line_label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'waterway', paint: { 'text-color': 'red' } },
    { id: 'shade', type: 'raster', source: 'ne2_shaded', paint: { 'raster-opacity': 0.3 } },
  ],
});

test('only the paint changes, never the source, the tiles or what is drawn', () => {
  const look = mapLook('dark', MATERIAL_PALETTES.dark);
  const before = JSON.parse(STYLE);
  const after = JSON.parse(paintMap(STYLE, look));
  const bare = (style: typeof before) => ({ ...style, layers: style.layers.map(({ paint: _, ...layer }: { paint: unknown }) => layer) });
  assert.deepEqual(bare(after), bare(before));
  assert.deepEqual(tileLayerIds(JSON.stringify(after)), tileLayerIds(STYLE));
  const paint = Object.fromEntries(after.layers.map((layer: { id: string; paint: unknown }) => [layer.id, layer.paint]));
  assert.deepEqual(paint.background, { 'background-color': look.land });
  assert.deepEqual(paint.water, { 'fill-color': look.water, 'fill-opacity': 0.4 });
  assert.deepEqual(paint.highway_minor, { 'line-color': look.street, 'line-width': 3 });
  assert.deepEqual(paint.highway_major_casing, { 'line-color': look.edge });
  assert.deepEqual(paint.highway_motorway_inner, { 'line-color': look.avenue });
  assert.equal(paint.waterway_line_label['text-color'], look.words);
  assert.deepEqual(paint.shade, { 'raster-opacity': 0.3 });
});

test('a theme that changes paints anew, and what cannot be read stays as it is', () => {
  const [dark, plain] = [mapLook('dark', MATERIAL_PALETTES.dark), mapLook('dark', PALETTES.dark)];
  assert.notEqual(paintMap(STYLE, dark), paintMap(STYLE, plain));
  assert.equal(paintMap(STYLE, dark), paintMap(STYLE, dark));
  assert.equal(paintMap('not a style', dark), 'not a style');
  assert.equal(JSON.parse(paintMap(buildFallbackMapStyle(true), dark)).layers[0].paint['background-color'], dark.land);
});
