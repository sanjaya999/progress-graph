/**
 * Raises contrast on OpenFreeMap's dark style so roads, water, parks and labels
 * remain legible outdoors and in dark mode without losing the calm dark aesthetic.
 */

interface MapLayer {
  id?: string;
  type?: string;
  'source-layer'?: string;
  paint?: Record<string, unknown>;
  [key: string]: unknown;
}

interface MapStyleSpec {
  layers?: MapLayer[];
  [key: string]: unknown;
}

/**
 * Returns a higher-contrast copy of a MapLibre dark style specification.
 * Pure function with no native dependencies so it can be unit-tested.
 */
export function enhanceDarkMapStyle<T extends MapStyleSpec>(style: T): T {
  if (!Array.isArray(style.layers)) return style;

  const layers = style.layers.map((layer) => {
    const id = (layer.id ?? '').toLowerCase();
    const src = (layer['source-layer'] ?? '').toLowerCase();
    const type = layer.type ?? '';
    const paint = layer.paint ? { ...layer.paint } : undefined;
    if (!paint) return layer;

    if (type === 'background') {
      paint['background-color'] = '#14171c';
      return { ...layer, paint };
    }

    // Water & waterways: distinct dark slate-blue.
    if (src.includes('water') || id.includes('water') || id.includes('ocean') || id.includes('river') || id.includes('lake')) {
      if (type === 'fill') {
        paint['fill-color'] = '#1d3958';
        paint['fill-opacity'] = 1;
      } else if (type === 'line') {
        paint['line-color'] = '#264b73';
      }
      return { ...layer, paint };
    }

    // Parks, forests, grass and green spaces: distinct dark forest green.
    if (
      src.includes('park') ||
      id.includes('park') ||
      id.includes('wood') ||
      id.includes('forest') ||
      id.includes('grass') ||
      id.includes('green') ||
      id.includes('garden') ||
      id.includes('pitch') ||
      id.includes('meadow')
    ) {
      if (type === 'fill') {
        paint['fill-color'] = '#1b3628';
        paint['fill-opacity'] = 0.95;
      }
      return { ...layer, paint };
    }

    // Buildings: subtle separation from land background.
    if (src.includes('building') || id.includes('building')) {
      if (type === 'fill') {
        paint['fill-color'] = '#222832';
        if ('fill-outline-color' in paint) paint['fill-outline-color'] = '#313946';
      }
      return { ...layer, paint };
    }

    // Roads, paths, highways and bridges: clear light-slate hierarchy.
    if (
      type === 'line' &&
      (src.includes('transportation') ||
        id.includes('road') ||
        id.includes('highway') ||
        id.includes('street') ||
        id.includes('motorway') ||
        id.includes('trunk') ||
        id.includes('primary') ||
        id.includes('secondary') ||
        id.includes('tertiary') ||
        id.includes('minor') ||
        id.includes('service') ||
        id.includes('path') ||
        id.includes('footway') ||
        id.includes('pedestrian') ||
        id.includes('bridge') ||
        id.includes('tunnel') ||
        id.includes('rail'))
    ) {
      if (id.includes('casing') || id.includes('outline')) {
        paint['line-color'] = '#0d1014';
      } else if (id.includes('motorway') || id.includes('trunk') || id.includes('primary')) {
        paint['line-color'] = '#738299';
      } else if (id.includes('secondary') || id.includes('tertiary')) {
        paint['line-color'] = '#5c697d';
      } else if (id.includes('path') || id.includes('footway') || id.includes('pedestrian')) {
        paint['line-color'] = '#566478';
      } else if (id.includes('rail')) {
        paint['line-color'] = '#4a5568';
      } else {
        paint['line-color'] = '#495466';
      }
      if ('line-opacity' in paint && typeof paint['line-opacity'] === 'number') {
        paint['line-opacity'] = Math.max(paint['line-opacity'], 0.9);
      }
      return { ...layer, paint };
    }

    // Place, road, park and water labels: crisp high-contrast light ink with dark halo.
    if (type === 'symbol') {
      if ('text-color' in paint) {
        if (id.includes('water')) {
          paint['text-color'] = '#8fb8e3';
        } else if (id.includes('park') || id.includes('green')) {
          paint['text-color'] = '#86c5a3';
        } else if (id.includes('city') || id.includes('town') || id.includes('place') || id.includes('country')) {
          paint['text-color'] = '#f1f5f9';
        } else {
          paint['text-color'] = '#dbe3ee';
        }
      }
      if ('text-halo-color' in paint || 'text-color' in paint) {
        paint['text-halo-color'] = '#0f1217';
        paint['text-halo-width'] = 1.6;
      }
      return { ...layer, paint };
    }

    return layer;
  });

  return { ...style, layers };
}
