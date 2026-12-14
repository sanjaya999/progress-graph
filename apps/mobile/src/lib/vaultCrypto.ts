/**
 * The Vault's sealed format: XChaCha20-Poly1305 (pure JS, so Hermes needs no Web Crypto)
 * under one 256-bit key that never leaves SecureStore. A sealed blob is
 * [format byte 1][24-byte random nonce][ciphertext and 16-byte tag].
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';

const FORMAT = 1;
export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;

export function seal(key: Uint8Array, plaintext: Uint8Array, nonce: Uint8Array): Uint8Array {
  const body = xchacha20poly1305(key, nonce).encrypt(plaintext);
  const out = new Uint8Array(1 + NONCE_BYTES + body.length);
  out[0] = FORMAT;
  out.set(nonce, 1);
  out.set(body, 1 + NONCE_BYTES);
  return out;
}

/** Throws when the blob was changed or sealed under another key. */
export function open(key: Uint8Array, sealed: Uint8Array): Uint8Array {
  if (sealed[0] !== FORMAT) throw new Error('Unknown vault format');
  const nonce = sealed.subarray(1, 1 + NONCE_BYTES);
  return xchacha20poly1305(key, nonce).decrypt(sealed.subarray(1 + NONCE_BYTES));
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Uint8Array(128);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    chunk +=
      ALPHABET[(n >> 18) & 63] +
      ALPHABET[(n >> 12) & 63] +
      (i + 1 < bytes.length ? ALPHABET[(n >> 6) & 63] : '=') +
      (i + 2 < bytes.length ? ALPHABET[n & 63] : '=');
    // Bounded string pieces keep Hermes from re-copying one huge string.
    if (chunk.length >= 8192) {
      parts.push(chunk);
      chunk = '';
    }
  }
  parts.push(chunk);
  return parts.join('');
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (LOOKUP[clean.charCodeAt(i)] << 18) |
      (LOOKUP[clean.charCodeAt(i + 1)] << 12) |
      ((LOOKUP[clean.charCodeAt(i + 2)] ?? 0) << 6) |
      (LOOKUP[clean.charCodeAt(i + 3)] ?? 0);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const c = char.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const size = b < 0x80 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    let c = size === 1 ? b : b & (0xff >> (size + 1));
    for (let k = 1; k < size; k++) c = (c << 6) | (bytes[i + k] & 63);
    i += size;
    text += String.fromCodePoint(c);
  }
  return text;
}
