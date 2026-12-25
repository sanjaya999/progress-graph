/** How far a picture is squeezed before it is encrypted, and which files the cache drops. */

export interface PictureLimits {
  maxEdge: number;
  targetBytes: number;
  maxBytes: number;
}

export interface CompressionStep {
  edge: number;
  quality: number;
}

const QUALITIES = [0.72, 0.6, 0.5, 0.4];
const SHRINK = [0.8, 0.62, 0.48];

/** Quality first, since people notice a smaller picture sooner; then smaller edges. */
export function compressionSteps(limits: PictureLimits): CompressionStep[] {
  return [
    ...QUALITIES.map((quality) => ({ edge: limits.maxEdge, quality })),
    ...SHRINK.flatMap((scale) => [0.5, 0.4].map((quality) => ({ edge: Math.round(limits.maxEdge * scale), quality }))),
  ];
}

/** Size that fits `edge` on the long side. Never enlarges. */
export function fitEdge(width: number, height: number, edge: number): { width: number; height: number } {
  const scale = Math.min(1, edge / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Renders step by step until one lands under the target, else keeps the smallest. Results not kept
 * go to `discard`. Throws when even the smallest is over the hard cap.
 */
export async function squeeze<R extends { bytes: number }>(
  limits: PictureLimits,
  render: (step: CompressionStep) => Promise<R>,
  discard: (result: R) => void,
): Promise<R> {
  let best: R | null = null;
  for (const step of compressionSteps(limits)) {
    const result = await render(step);
    if (!best || result.bytes < best.bytes) {
      if (best) discard(best);
      best = result;
    } else {
      discard(result);
    }
    if (best.bytes <= limits.targetBytes) return best;
  }
  if (best && best.bytes <= limits.maxBytes) return best;
  if (best) discard(best);
  throw new Error('This picture is too large to send.');
}

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** Why a file that is sent as it is cannot be, or null. */
export function refuseFile(kind: 'gif' | 'voice', bytes: number, maxBytes: number): string | null {
  if (bytes <= maxBytes) return null;
  return kind === 'gif'
    ? `This GIF is ${megabytes(bytes)}. GIFs can be up to ${megabytes(maxBytes)}.`
    : `This recording is ${megabytes(bytes)}. Recordings can be up to ${megabytes(maxBytes)}.`;
}

export interface CachedFile {
  id: string;
  name: string;
  bytes: number;
  usedAt: number;
}

export const MEDIA_CACHE_BYTES = 200_000_000;

/** Files to delete so the rest fit, least recently used first. `keep` was just written. */
export function evictions(files: readonly CachedFile[], limitBytes: number, keep?: string): CachedFile[] {
  let total = files.reduce((sum, file) => sum + file.bytes, 0);
  const out: CachedFile[] = [];
  for (const file of [...files].sort((a, b) => a.usedAt - b.usedAt)) {
    if (total <= limitBytes) break;
    if (file.id === keep) continue;
    total -= file.bytes;
    out.push(file);
  }
  return out;
}

/** Recorders and pickers name these types in several ways; `mediaRefSchema` accepts one of each. */
export function sentMime(kind: 'gif' | 'voice', mime: string): string {
  if (kind === 'gif') return 'image/gif';
  if (mime === 'audio/webm') return 'audio/webm';
  return mime === 'audio/aac' || mime === 'audio/x-aac' ? 'audio/aac' : 'audio/mp4';
}

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
};

export const extensionOf = (mime: string) => EXTENSIONS[mime] ?? 'bin';
