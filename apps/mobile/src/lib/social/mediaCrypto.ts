/**
 * `encryptMedia` and `decryptMedia` of core, in slices. Hermes runs the cipher at a few megabytes a
 * second, so sealing a GIF in one go would freeze the screen; here the JS thread is given back
 * between slices. The bytes are the same as core's: a test opens each with the other.
 */
import { poly1305 } from '@noble/ciphers/_poly1305';
import { xchacha20 } from '@noble/ciphers/chacha';
import { DecryptError, fromBase64Url, toBase64Url, utf8Encode } from '@progress-graph/core';
import type { RandomBytes } from '@progress-graph/core';

import { toBase64 } from '../vaultCrypto';

const FORMAT = 1;
const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + NONCE_BYTES;
/** Core's associated data for a file. */
const AAD = utf8Encode(JSON.stringify(['pg-social/v1/media']));
/** About a frame's work on a mid-range phone. A multiple of the cipher's 64-byte block. */
const SLICE = 32 * 1024;

export type Yield = () => Promise<void>;

function lengths(aad: number, data: number): Uint8Array {
  const out = new Uint8Array(16);
  // Both are far below 2^32.
  new DataView(out.buffer).setUint32(0, aad, true);
  new DataView(out.buffer).setUint32(8, data, true);
  return out;
}

const padding = (length: number) => new Uint8Array((16 - (length % 16)) % 16);

function authenticator(key: Uint8Array, nonce: Uint8Array) {
  const mac = poly1305.create(xchacha20(key, nonce, new Uint8Array(32)));
  mac.update(AAD).update(padding(AAD.length));
  return {
    add: (ciphertext: Uint8Array) => void mac.update(ciphertext),
    tag: (length: number) => mac.update(padding(length)).update(lengths(AAD.length, length)).digest(),
  };
}

/** Bytes 0 to `SLICE` of the message use the cipher's counter from 1; 0 made the authenticator's key. */
const counterAt = (offset: number) => 1 + offset / 64;

export async function sealMedia(bytes: Uint8Array, random: RandomBytes, yieldNow: Yield): Promise<{ key: string; sealed: Uint8Array }> {
  const key = random(KEY_BYTES);
  const nonce = random(NONCE_BYTES);
  if (key.length !== KEY_BYTES || nonce.length !== NONCE_BYTES) throw new Error('The random source returned too few bytes');
  const sealed = new Uint8Array(HEADER_BYTES + bytes.length + TAG_BYTES);
  sealed[0] = FORMAT;
  sealed.set(nonce, 1);
  const mac = authenticator(key, nonce);
  for (let offset = 0; offset < bytes.length; offset += SLICE) {
    // Written to its own array first: the cipher is much faster on aligned memory.
    const slice = xchacha20(key, nonce, bytes.slice(offset, offset + SLICE), undefined, counterAt(offset));
    mac.add(slice);
    sealed.set(slice, HEADER_BYTES + offset);
    await yieldNow();
  }
  sealed.set(mac.tag(bytes.length), HEADER_BYTES + bytes.length);
  return { key: toBase64Url(key), sealed };
}

/** Nothing is returned unless the whole file is authentic. */
export async function openMedia(sealed: Uint8Array, key: string, yieldNow: Yield): Promise<Uint8Array> {
  const length = sealed.length - HEADER_BYTES - TAG_BYTES;
  let raw: Uint8Array;
  try {
    raw = fromBase64Url(key);
  } catch {
    throw new DecryptError();
  }
  if (length < 0 || sealed[0] !== FORMAT || raw.length !== KEY_BYTES) throw new DecryptError();
  const nonce = sealed.slice(1, HEADER_BYTES);
  const mac = authenticator(raw, nonce);
  const out = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += SLICE) {
    const slice = sealed.slice(HEADER_BYTES + offset, HEADER_BYTES + Math.min(length, offset + SLICE));
    mac.add(slice);
    out.set(xchacha20(raw, nonce, slice, undefined, counterAt(offset)), offset);
    await yieldNow();
  }
  const tag = mac.tag(length);
  let difference = 0;
  for (let i = 0; i < TAG_BYTES; i++) difference |= tag[i] ^ sealed[HEADER_BYTES + length + i];
  if (difference !== 0) throw new DecryptError();
  return out;
}

/** Bytes per slice: a multiple of three, so the pieces join into one valid base64 string. */
const ENCODE_SLICE = 48 * 1024;

export async function encodeBase64(bytes: Uint8Array, yieldNow: Yield): Promise<string> {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += ENCODE_SLICE) {
    parts.push(toBase64(bytes.subarray(offset, offset + ENCODE_SLICE)));
    await yieldNow();
  }
  return parts.join('');
}

const VALUES = new Uint8Array(128);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((char, value) => {
  VALUES[char.charCodeAt(0)] = value;
});

/** Characters per slice: a multiple of four. */
const DECODE_SLICE = 64 * 1024;

/** `text` is what the file system module returns: padded base64 without line breaks. */
export async function decodeBase64(text: string, yieldNow: Yield): Promise<Uint8Array> {
  const end = text.endsWith('==') ? text.length - 2 : text.endsWith('=') ? text.length - 1 : text.length;
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let o = 0;
  for (let start = 0; start < end; start += DECODE_SLICE) {
    const stop = Math.min(end, start + DECODE_SLICE);
    for (let i = start; i < stop; i += 4) {
      const n =
        (VALUES[text.charCodeAt(i)] << 18) |
        (VALUES[text.charCodeAt(i + 1)] << 12) |
        (i + 2 < end ? VALUES[text.charCodeAt(i + 2)] << 6 : 0) |
        (i + 3 < end ? VALUES[text.charCodeAt(i + 3)] : 0);
      // Writes past the end of a typed array are ignored.
      out[o++] = (n >> 16) & 255;
      out[o++] = (n >> 8) & 255;
      out[o++] = n & 255;
    }
    await yieldNow();
  }
  return out;
}
