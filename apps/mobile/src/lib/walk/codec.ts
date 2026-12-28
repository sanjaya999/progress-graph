/**
 * Compact, versioned binary codec for cleaned walk routes and finished walks.
 *
 * Route wire format (v1, base64url encoded without padding):
 *   Header:
 *     - version: uint8 (1)
 *     - count:   unsigned LEB128 varint (number of CleanPoints)
 *     - if count > 0:
 *         - startTimeDs: unsigned LEB128 varint (first point's timeMs / 100, rounded)
 *   Per point i = 0..count-1:
 *     - flags:   uint8
 *         bit 0 (0x01): newSegment (1 if segment incremented from previous point)
 *         bit 1 (0x02): hasAlt (1 if altitudeM is present)
 *     - dLat:    zigzag-encoded signed LEB128 varint (delta in 1e-6 degrees, ~0.11 m)
 *     - dLng:    zigzag-encoded signed LEB128 varint (delta in 1e-6 degrees, ~0.11 m)
 *     - dTimeDs: unsigned LEB128 varint (for i === 0 always 0; else delta in 100 ms ticks)
 *     - dAltDm:  if hasAlt, zigzag-encoded signed LEB128 varint (delta in 0.1 m from last known alt)
 *
 * Typical encoded size at 1 point/sec:
 *   - 1-hour walk (3,600 pts): ~24 KB base64url
 *   - 3-hour walk (10,800 pts): ~72 KB base64url
 *
 * Pure TypeScript with zero Node/React Native dependencies so both mobile and web API can use it.
 */
import { WALK_FORMAT_VERSION } from './types.ts';
import type { CleanPoint, SerializedWalkV1, WalkRecord } from './types.ts';

const ROUTE_CODEC_VERSION = 1;
const FLAG_NEW_SEGMENT = 0x01;
const FLAG_HAS_ALT = 0x02;
const COORD_SCALE = 1_000_000; // 1e-6 deg (~0.11 m at equator)
const TIME_QUANTUM_MS = 100; // 0.1 s
const ALT_SCALE = 10; // 0.1 m

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64URL_ALPHABET.length; i++) {
  B64URL_LOOKUP[B64URL_ALPHABET.charCodeAt(i)] = i;
}

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      B64URL_ALPHABET[(n >> 18) & 63] +
      B64URL_ALPHABET[(n >> 12) & 63] +
      B64URL_ALPHABET[(n >> 6) & 63] +
      B64URL_ALPHABET[n & 63];
  }
  const rem = len - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63] + B64URL_ALPHABET[(n >> 12) & 63];
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      B64URL_ALPHABET[(n >> 18) & 63] +
      B64URL_ALPHABET[(n >> 12) & 63] +
      B64URL_ALPHABET[(n >> 6) & 63];
  }
  return out;
}

function fromBase64Url(input: string): Uint8Array {
  if (input.length === 0) return new Uint8Array(0);
  const rem = input.length % 4;
  if (rem === 1) throw new Error('Invalid base64url route encoding');
  const outLen = Math.floor((input.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let o = 0;
  let i = 0;
  const fullGroups = input.length - rem;
  while (i < fullGroups) {
    const a = decodeChar(input, i++);
    const b = decodeChar(input, i++);
    const c = decodeChar(input, i++);
    const d = decodeChar(input, i++);
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = (n >> 16) & 0xff;
    out[o++] = (n >> 8) & 0xff;
    out[o++] = n & 0xff;
  }
  if (rem === 2) {
    const a = decodeChar(input, i++);
    const b = decodeChar(input, i++);
    const n = (a << 18) | (b << 12);
    out[o++] = (n >> 16) & 0xff;
  } else if (rem === 3) {
    const a = decodeChar(input, i++);
    const b = decodeChar(input, i++);
    const c = decodeChar(input, i++);
    const n = (a << 18) | (b << 12) | (c << 6);
    out[o++] = (n >> 16) & 0xff;
    out[o++] = (n >> 8) & 0xff;
  }
  return out;
}

function decodeChar(str: string, index: number): number {
  const code = str.charCodeAt(index);
  const val = code < 128 ? B64URL_LOOKUP[code] : -1;
  if (val < 0) throw new Error(`Invalid base64url character at index ${index}`);
  return val;
}

function writeVarint(buf: number[], value: number): void {
  // Handle up to 53-bit safe non-negative integers (needed for epoch deciseconds).
  let v = Math.floor(value);
  if (v < 0) throw new Error(`Varint must be non-negative: ${value}`);
  while (v >= 0x80) {
    buf.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  buf.push(v & 0x7f);
}

function writeSignedVarint(buf: number[], value: number): void {
  // Zigzag encoding for 53-bit safe integers: 0 -> 0, -1 -> 1, 1 -> 2, -2 -> 3, ...
  const v = Math.round(value);
  const zigzag = v >= 0 ? v * 2 : -v * 2 - 1;
  writeVarint(buf, zigzag);
}

interface Reader {
  bytes: Uint8Array;
  pos: number;
}

function readVarint(r: Reader): number {
  let result = 0;
  let multiplier = 1;
  while (true) {
    if (r.pos >= r.bytes.length) throw new Error('Unexpected end of route buffer');
    const byte = r.bytes[r.pos++];
    result += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return result;
    multiplier *= 128;
    if (multiplier > Number.MAX_SAFE_INTEGER) throw new Error('Varint overflow in route buffer');
  }
}

function readSignedVarint(r: Reader): number {
  const zigzag = readVarint(r);
  return zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2;
}

/** Encodes a cleaned walk route into a compact, versioned base64url string. */
export function encodeRoute(points: readonly CleanPoint[]): string {
  const buf: number[] = [];
  buf.push(ROUTE_CODEC_VERSION);
  writeVarint(buf, points.length);
  if (points.length === 0) return toBase64Url(new Uint8Array(buf));

  let prevLat = 0;
  let prevLng = 0;
  let prevTimeDs = Math.round(points[0].timeMs / TIME_QUANTUM_MS);
  let prevAltDm = 0;
  let prevSegment = points[0].segment;

  writeVarint(buf, prevTimeDs);

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const lat = Math.round(pt.lat * COORD_SCALE);
    const lng = Math.round(pt.lng * COORD_SCALE);
    const timeDs = Math.max(prevTimeDs, Math.round(pt.timeMs / TIME_QUANTUM_MS));
    const hasAlt = pt.altitudeM !== null && Number.isFinite(pt.altitudeM);
    const newSegment = i > 0 && pt.segment !== prevSegment;

    const flags = (newSegment ? FLAG_NEW_SEGMENT : 0) | (hasAlt ? FLAG_HAS_ALT : 0);
    buf.push(flags);
    writeSignedVarint(buf, lat - prevLat);
    writeSignedVarint(buf, lng - prevLng);
    writeVarint(buf, i === 0 ? 0 : timeDs - prevTimeDs);
    if (hasAlt) {
      const altDm = Math.round((pt.altitudeM as number) * ALT_SCALE);
      writeSignedVarint(buf, altDm - prevAltDm);
      prevAltDm = altDm;
    }

    prevLat = lat;
    prevLng = lng;
    prevTimeDs = timeDs;
    prevSegment = pt.segment;
  }

  return toBase64Url(new Uint8Array(buf));
}

/** Decodes a compact base64url route string back into CleanPoints. */
export function decodeRoute(encoded: string): CleanPoint[] {
  if (!encoded) return [];
  const bytes = fromBase64Url(encoded);
  if (bytes.length === 0) return [];
  const r: Reader = { bytes, pos: 0 };
  const version = bytes[r.pos++];
  if (version !== ROUTE_CODEC_VERSION) {
    throw new Error(`Unsupported route codec version: ${version}`);
  }
  const count = readVarint(r);
  if (count === 0) return [];

  let lat = 0;
  let lng = 0;
  let timeDs = readVarint(r);
  let altDm = 0;
  let segment = 0;

  const points: CleanPoint[] = new Array(count);
  for (let i = 0; i < count; i++) {
    if (r.pos >= r.bytes.length) throw new Error('Truncated route data');
    const flags = r.bytes[r.pos++];
    if (i > 0 && (flags & FLAG_NEW_SEGMENT) !== 0) segment++;
    const hasAlt = (flags & FLAG_HAS_ALT) !== 0;

    lat += readSignedVarint(r);
    lng += readSignedVarint(r);
    timeDs += readVarint(r);
    let altitudeM: number | null = null;
    if (hasAlt) {
      altDm += readSignedVarint(r);
      altitudeM = altDm / ALT_SCALE;
    }

    points[i] = {
      lat: lat / COORD_SCALE,
      lng: lng / COORD_SCALE,
      timeMs: timeDs * TIME_QUANTUM_MS,
      altitudeM,
      segment,
    };
  }

  return points;
}

/** Produces the plain, versioned, JSON-serialisable form of an app-recorded walk. */
export function serializeWalk(walk: WalkRecord): SerializedWalkV1 {
  return {
    version: WALK_FORMAT_VERSION,
    id: walk.id,
    title: walk.title,
    startedAt: walk.startedAt,
    endedAt: walk.endedAt,
    dateKey: walk.dateKey,
    distanceM: Math.round(walk.distanceM * 10) / 10,
    movingMs: Math.round(walk.movingMs),
    elapsedMs: Math.round(walk.elapsedMs),
    avgPaceSecPerKm: walk.avgPaceSecPerKm !== null ? Math.round(walk.avgPaceSecPerKm * 10) / 10 : null,
    elevationGainM: Math.round(walk.elevationGainM * 10) / 10,
    elevationLossM: Math.round(walk.elevationLossM * 10) / 10,
    steps: Math.max(0, Math.round(walk.steps)),
    ...knownAboutSteps(walk),
    caloriesKcal: walk.caloriesKcal !== null ? Math.round(walk.caloriesKcal) : null,
    weightKg: walk.weightKg !== null ? Math.round(walk.weightKg * 10) / 10 : null,
    route: walk.routeEncoded,
    updatedAt: walk.updatedAt,
    deletedAt: walk.deletedAt,
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Only what is known, so a backup never says more than the phone did. */
export function knownAboutSteps(walk: { stepsCounted?: unknown; confirmedWalk?: unknown }): Pick<WalkRecord, 'stepsCounted' | 'confirmedWalk'> {
  return {
    ...(typeof walk.stepsCounted === 'boolean' ? { stepsCounted: walk.stepsCounted } : {}),
    ...(typeof walk.confirmedWalk === 'boolean' ? { confirmedWalk: walk.confirmedWalk } : {}),
  };
}

/** Validates and converts a plain JSON object (SerializedWalkV1) back into a WalkRecord. */
export function deserializeWalk(raw: unknown): WalkRecord {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid walk payload');
  const d = raw as Record<string, unknown>;
  if (d.version !== WALK_FORMAT_VERSION) {
    throw new Error(`Unsupported walk format version: ${String(d.version)}`);
  }
  if (typeof d.id !== 'string' || !d.id) throw new Error('Missing walk id');
  if (typeof d.title !== 'string') throw new Error('Missing walk title');
  if (!isFiniteNumber(d.startedAt) || !isFiniteNumber(d.endedAt)) throw new Error('Invalid walk timestamps');
  if (typeof d.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.dateKey)) throw new Error('Invalid dateKey');
  if (!isFiniteNumber(d.distanceM) || !isFiniteNumber(d.movingMs) || !isFiniteNumber(d.elapsedMs)) {
    throw new Error('Invalid walk figures');
  }
  if (!isFiniteNumber(d.updatedAt)) throw new Error('Invalid updatedAt');
  const route = d.route === null || d.route === undefined ? null : typeof d.route === 'string' ? d.route : null;
  // Validate route string decodes cleanly when present.
  if (route !== null) decodeRoute(route);

  return {
    version: WALK_FORMAT_VERSION,
    id: d.id,
    title: d.title,
    startedAt: d.startedAt,
    endedAt: d.endedAt,
    dateKey: d.dateKey,
    source: 'app',
    sourceApp: null,
    externalId: null,
    distanceM: d.distanceM,
    movingMs: d.movingMs,
    elapsedMs: d.elapsedMs,
    avgPaceSecPerKm: isFiniteNumber(d.avgPaceSecPerKm) ? d.avgPaceSecPerKm : null,
    elevationGainM: isFiniteNumber(d.elevationGainM) ? d.elevationGainM : 0,
    elevationLossM: isFiniteNumber(d.elevationLossM) ? d.elevationLossM : 0,
    steps: isFiniteNumber(d.steps) ? Math.max(0, Math.round(d.steps)) : 0,
    ...knownAboutSteps(d),
    caloriesKcal: isFiniteNumber(d.caloriesKcal) ? Math.round(d.caloriesKcal) : null,
    weightKg: isFiniteNumber(d.weightKg) ? d.weightKg : null,
    routeEncoded: route,
    updatedAt: d.updatedAt,
    deletedAt: isFiniteNumber(d.deletedAt) ? d.deletedAt : null,
  };
}
