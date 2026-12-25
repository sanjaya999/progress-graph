/** How far a picture is squeezed before it is encrypted, which received ones are drawn, and which files the cache drops. */
import { fromBase64 } from '../vaultCrypto';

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
  /** Where it was shown, to delete it with the message or the chat. */
  chat: string;
  message: string;
}

/** Whose files to delete. */
export type FileOwner = { message: string } | { chat: string };

export const isOwnedBy = (file: Pick<CachedFile, 'chat' | 'message'>, owner: FileOwner) =>
  'message' in owner ? file.message === owner.message : file.chat === owner.chat;

export const MEDIA_CACHE_BYTES = 200_000_000;
/** Opened files not looked at for this long are deleted; they can be fetched again. */
export const MEDIA_CACHE_MS = 14 * 24 * 60 * 60_000;

/** Files last used before `since`, and more until the rest fit, least recently used first. `keep` was just written. */
export function evictions(files: readonly CachedFile[], limitBytes: number, keep?: string, since = 0): CachedFile[] {
  let total = files.reduce((sum, file) => sum + file.bytes, 0);
  const out: CachedFile[] = [];
  for (const file of [...files].sort((a, b) => a.usedAt - b.usedAt)) {
    if (total <= limitBytes && file.usedAt >= since) break;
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

/** Longest edge of a picture that is decoded. This app sends none over 1,280. */
export const PICTURE_MAX_EDGE = 2_048;
const BLUR_MAX_EDGE = 256;

const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/**
 * The size a picture's own header declares, read without decoding it: a file of a few hundred bytes
 * can unfold into gigabytes. Null when it is not a WebP, JPEG, PNG or GIF.
 */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (text(bytes, 0, 4) === 'GIF8') return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20) };
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') {
    if (bytes.length < 30) return null;
    switch (text(bytes, 12, 4)) {
      case 'VP8 ':
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      case 'VP8L': {
        const bits = view.getUint32(21, true);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      case 'VP8X':
        return { width: (view.getUint32(24, true) & 0xffffff) + 1, height: (view.getUint32(26, true) >>> 8) + 1 };
    }
    return null;
  }
  if (view.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 <= bytes.length; ) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    // A frame header, which three other markers share the range of.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    }
    if (marker === 0xda || marker === 0xd9) return null;
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

export function isDrawable(bytes: Uint8Array, maxEdge = PICTURE_MAX_EDGE): boolean {
  const size = pictureSize(bytes);
  return size !== null && size.width > 0 && size.height > 0 && Math.max(size.width, size.height) <= maxEdge;
}

/** Whether a blur, which came inside a message, is as small as it should be. */
export function isDrawableBlur(uri: string): boolean {
  try {
    return isDrawable(fromBase64(uri.slice(uri.indexOf(',') + 1)), BLUR_MAX_EDGE);
  } catch {
    return false;
  }
}

export const extensionOf = (mime: string) => EXTENSIONS[mime] ?? 'bin';
