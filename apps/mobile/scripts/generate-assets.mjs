/**
 * Generates the monochrome Progress Graph PNG assets with no image libraries:
 * shapes are rasterised with signed-distance anti-aliasing and encoded as raw
 * RGBA PNGs. Run with `pnpm --filter @progress-graph/mobile assets`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function hex(color) {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
}

function createCanvas(width, height, background) {
  const data = Buffer.alloc(width * height * 4);
  if (background) {
    const [r, g, b] = hex(background);
    for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
  }

  /** Source-over blend of `color` wherever `distance(x, y)` is inside the shape. */
  function paint(color, bounds, distance) {
    const [r, g, b] = hex(color);
    const [x0, y0, x1, y1] = bounds;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, Math.ceil(x1)); x++) {
        const coverage = Math.min(1, Math.max(0, 0.5 - distance(x + 0.5, y + 0.5)));
        if (coverage <= 0) continue;
        const i = (y * width + x) * 4;
        const under = data[i + 3] / 255;
        const alpha = coverage + under * (1 - coverage);
        const mix = (top, bottom) => Math.round((top * coverage + bottom * under * (1 - coverage)) / alpha);
        data.set([mix(r, data[i]), mix(g, data[i + 1]), mix(b, data[i + 2]), Math.round(alpha * 255)], i);
      }
    }
  }

  return {
    roundRect(x, y, w, h, radius, color) {
      paint(color, [x - 1, y - 1, x + w + 1, y + h + 1], (px, py) => {
        const qx = Math.abs(px - (x + w / 2)) - (w / 2 - radius);
        const qy = Math.abs(py - (y + h / 2)) - (h / 2 - radius);
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
      });
    },
    circle(cx, cy, radius, color) {
      paint(color, [cx - radius - 1, cy - radius - 1, cx + radius + 1, cy + radius + 1],
        (px, py) => Math.hypot(px - cx, py - cy) - radius);
    },
    polyline(points, thickness, color) {
      const half = thickness / 2;
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      const bounds = [Math.min(...xs) - half - 1, Math.min(...ys) - half - 1, Math.max(...xs) + half + 1, Math.max(...ys) + half + 1];
      paint(color, bounds, (px, py) => {
        let best = Infinity;
        for (let i = 1; i < points.length; i++) {
          const [ax, ay] = points[i - 1];
          const [bx, by] = points[i];
          const dx = bx - ax;
          const dy = by - ay;
          const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
          best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
        }
        return best - half;
      });
    },
    pixels: data,
    save(name) {
      writeFileSync(join(outDir, name), encodePng(width, height, data));
      console.log(`wrote assets/${name} (${width}x${height})`);
    },
  };
}

const REGULAR = { stroke: 0.1, dot: 0.095 };
/** At 24dp the regular stroke thins to ~2px and reads as a smudge, so the status bar gets a heavier cut. */
const BOLD = { stroke: 0.15, dot: 0.13 };

/** The mark: a climbing line ending in a dot, centred in a square of `span` px. */
function mark(canvas, size, span, color, weight = REGULAR) {
  const origin = (size - span) / 2;
  const at = (x, y) => [origin + x * span, origin + y * span];
  const points = [at(0.08, 0.76), at(0.34, 0.48), at(0.54, 0.62), at(0.88, 0.24)];
  canvas.polyline(points, span * weight.stroke, color);
  const [cx, cy] = points[points.length - 1];
  canvas.circle(cx, cy, span * weight.dot, color);
}

function markAsset(name, size, spanRatio, color, background, weight) {
  const canvas = createCanvas(size, size, background);
  mark(canvas, size, size * spanRatio, color, weight);
  canvas.save(name);
  return canvas;
}

/**
 * Android draws a notification's small icon from its alpha channel alone and
 * tints it; any opaque background pixel turns the whole square into a grey
 * tile. Fail the run instead of shipping that.
 */
function assertAlphaSilhouette(name, size, { pixels }) {
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, a] = pixels.subarray(i, i + 4);
    if (a > 0 && (r !== 255 || g !== 255 || b !== 255)) throw new Error(`${name}: pixel ${i / 4} is not pure white`);
  }
  for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
    if (pixels[(y * size + x) * 4 + 3] !== 0) throw new Error(`${name}: corner (${x}, ${y}) is not transparent`);
  }
}

markAsset('icon.png', 1024, 0.66, '#FFFFFF', '#000000');
// Adaptive icons are masked to roughly the central two thirds.
markAsset('adaptive-icon.png', 1024, 0.48, '#FFFFFF');
markAsset('splash-icon.png', 512, 0.86, '#000000');
markAsset('splash-icon-dark.png', 512, 0.86, '#FFFFFF');
// 24dp at xxxhdpi; the glyph stays inside the 20dp live area.
assertAlphaSilhouette('notification-icon.png', 96, markAsset('notification-icon.png', 96, 0.84, '#FFFFFF', undefined, BOLD));
// The launcher icon at notification size. Android crops it to a circle, so the mark sits inside the inscribed circle.
markAsset('notification-large-icon.png', 256, 0.56, '#FFFFFF', '#000000');

function widgetPreview(name, draw, width = 640, height = 300) {
  const canvas = createCanvas(width, height);
  canvas.roundRect(0, 0, width, height, 48, '#EBEBEB');
  canvas.roundRect(2, 2, width - 4, height - 4, 46, '#FFFFFF');
  draw(canvas);
  canvas.save(name);
}

const INK = '#222222';
const INK2 = '#717171';
const TRACK = '#F2F2F2';
const DONE = '#008A05';
const SEMI = '#D97706';

/**
 * A 2×2 tile as src/widgets/kit.tsx lays it out: a label on top, then a big
 * number with its unit, one supporting line and an optional bar.
 */
function tilePreview(name, { label = 110, dot, hero, heroColor = INK, unit = 0, support, supportColor = INK2, progress }) {
  widgetPreview(name, (canvas) => {
    const x = 36;
    if (dot) canvas.circle(x + 8, 49, 8, dot);
    canvas.roundRect(dot ? x + 26 : x, 40, label, 18, 9, INK2);
    const shift = progress ? 0 : 32;
    canvas.roundRect(x, 150 + shift, hero, 64, 14, heroColor);
    if (unit) canvas.roundRect(x + hero + 12, 190 + shift, unit, 22, 11, INK2);
    canvas.roundRect(x, 228 + shift, support, 16, 8, supportColor);
    if (progress) {
      canvas.roundRect(x, 262, 228, 12, 6, TRACK);
      canvas.roundRect(x, 262, Math.max(12, Math.round(228 * progress.fill)), 12, 6, progress.color);
    }
  }, 300, 300);
}

tilePreview('widget-streak-preview.png', { label: 90, hero: 76, unit: 64, support: 150, supportColor: DONE });
tilePreview('widget-momentum-small-preview.png', { label: 130, hero: 150, support: 170, supportColor: DONE });
tilePreview('widget-goals-preview.png', { label: 80, hero: 44, unit: 110, support: 120, supportColor: SEMI, progress: { fill: 0.6, color: INK } });
tilePreview('widget-calories-preview.png', { label: 110, hero: 130, unit: 84, support: 170, progress: { fill: 0.45, color: INK } });
tilePreview('widget-protein-preview.png', { label: 100, hero: 84, unit: 24, support: 150, progress: { fill: 0.7, color: INK } });
tilePreview('widget-water-preview.png', { label: 80, hero: 130, unit: 40, support: 140, progress: { fill: 0.55, color: INK } });
tilePreview('widget-weight-preview.png', { label: 100, hero: 120, unit: 40, support: 170 });
tilePreview('widget-collection-preview.png', { label: 120, dot: '#3B82F6', hero: 104, unit: 64, support: 180, supportColor: DONE, progress: { fill: 0.82, color: DONE } });
tilePreview('widget-gym-preview.png', { label: 120, hero: 120, support: 150 });

widgetPreview('widget-momentum-preview.png', (canvas) => {
  canvas.roundRect(40, 40, 150, 18, 9, INK2);
  canvas.roundRect(40, 150, 200, 72, 14, INK);
  canvas.roundRect(40, 240, 190, 16, 8, DONE);
  [70, 96, 58, 120, 104, 140, 168].forEach((height, i) => {
    canvas.roundRect(340 + i * 38, 236 - height, 24, height, 8, height > 90 ? DONE : SEMI);
    canvas.roundRect(344 + i * 38, 248, 16, 12, 6, INK2);
  });
});

widgetPreview('widget-today-preview.png', (canvas) => {
  canvas.roundRect(40, 40, 220, 18, 9, INK2);
  [DONE, SEMI, '#DDDDDD'].forEach((color, i) => {
    canvas.circle(52, 100 + i * 44, 12, color);
    canvas.roundRect(80, 92 + i * 44, 300 - i * 50, 16, 8, INK);
    if (i === 0) canvas.roundRect(550, 92, 50, 16, 8, INK2);
  });
  canvas.roundRect(40, 226, 560, 2, 1, '#EBEBEB');
  canvas.roundRect(40, 248, 170, 18, 9, INK);
  canvas.roundRect(450, 248, 150, 18, 9, INK2);
});
