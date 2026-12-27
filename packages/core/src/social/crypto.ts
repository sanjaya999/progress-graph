/**
 * End-to-end encryption for friends' messages, photos and calls. Both clients
 * use this module; the server only ever stores what it returns. The design and
 * its limits are in docs/social.md.
 *
 * - Every account has one X25519 identity key, made on the first device from a
 *   random 32-byte seed. The seed reaches another device either sealed under a
 *   140-bit recovery code or sealed to that device by one already signed in.
 * - Every conversation has a random 256-bit key per epoch, sealed to each
 *   member. The epoch moves whenever membership or a member's identity changes,
 *   so a newcomer cannot read the past and someone who left cannot read on.
 * - Everything is XChaCha20-Poly1305 with a random nonce and bound by its
 *   associated data to where it belongs, so the server cannot move a message to
 *   another conversation, sender or id.
 *
 * Randomness is passed in: Hermes has no Web Crypto.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { concatBytes, fromBase64Url, toBase64Url, utf8Decode, utf8Encode } from './bytes';

/** Returns `length` cryptographically secure random bytes. */
export type RandomBytes = (length: number) => Uint8Array;

const FORMAT = 1;
const KEY_BYTES = 32;
const NONCE_BYTES = 24;
const PAD_BLOCK = 64;

/** Thrown for anything that cannot be opened: wrong key, wrong place, changed or malformed. */
export class DecryptError extends Error {
  constructor() {
    super('This could not be decrypted');
    this.name = 'DecryptError';
  }
}

function derive(secret: Uint8Array, purpose: string, salt?: Uint8Array): Uint8Array {
  return hkdf(sha256, secret, salt, utf8Encode(`pg-social/v1/${purpose}`), KEY_BYTES);
}

/** JSON keeps the parts apart: no two different lists encode to the same bytes. */
function context(purpose: string, ...parts: readonly (string | number)[]): Uint8Array {
  return utf8Encode(JSON.stringify([`pg-social/v1/${purpose}`, ...parts]));
}

/** [format 1][24-byte nonce][ciphertext and tag] */
function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array, random: RandomBytes): Uint8Array {
  const nonce = random(NONCE_BYTES);
  if (nonce.length !== NONCE_BYTES) throw new Error('The random source returned too few bytes');
  return concatBytes(Uint8Array.of(FORMAT), nonce, xchacha20poly1305(key, nonce, aad).encrypt(plaintext));
}

function open(key: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array {
  try {
    if (sealed[0] !== FORMAT) throw new DecryptError();
    const nonce = sealed.subarray(1, 1 + NONCE_BYTES);
    return xchacha20poly1305(key, nonce, aad).decrypt(sealed.subarray(1 + NONCE_BYTES));
  } catch {
    throw new DecryptError();
  }
}

/** Hides a short text's exact length: [4-byte length][bytes][zeros to a 64-byte boundary]. */
function pad(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil((bytes.length + 4) / PAD_BLOCK) * PAD_BLOCK);
  out[0] = (bytes.length >>> 24) & 255;
  out[1] = (bytes.length >>> 16) & 255;
  out[2] = (bytes.length >>> 8) & 255;
  out[3] = bytes.length & 255;
  out.set(bytes, 4);
  return out;
}

function unpad(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4) throw new DecryptError();
  const length = bytes[0] * 0x1000000 + ((bytes[1] << 16) | (bytes[2] << 8) | bytes[3]);
  if (length > bytes.length - 4) throw new DecryptError();
  return bytes.subarray(4, 4 + length);
}

function sealJson(key: Uint8Array, value: unknown, aad: Uint8Array, random: RandomBytes): string {
  return toBase64Url(seal(key, pad(utf8Encode(JSON.stringify(value))), aad, random));
}

/** The caller still has to validate the value: a member's client may be buggy or hostile. */
function openJson(key: Uint8Array, sealed: string, aad: Uint8Array): unknown {
  let bytes: Uint8Array;
  try {
    bytes = fromBase64Url(sealed);
  } catch {
    throw new DecryptError();
  }
  const text = utf8Decode(unpad(open(key, bytes, aad)));
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DecryptError();
  }
}

/** A digest as six groups of five digits, for a person to compare. */
function thirtyDigits(digest: Uint8Array): string {
  const groups: string[] = [];
  for (let i = 0; i < 6; i++) {
    const value = digest[i * 4] * 0x1000000 + ((digest[i * 4 + 1] << 16) | (digest[i * 4 + 2] << 8) | digest[i * 4 + 3]);
    groups.push(String(value % 100_000).padStart(5, '0'));
  }
  return groups.join(' ');
}

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export interface Identity {
  /** 32 secret bytes. Everything else follows from them. */
  seed: Uint8Array;
  privateKey: Uint8Array;
  /** Base64url. */
  publicKey: string;
}

export function identityFromSeed(seed: Uint8Array): Identity {
  if (seed.length !== KEY_BYTES) throw new Error('An identity seed is 32 bytes');
  const privateKey = derive(seed, 'identity');
  return { seed, privateKey, publicKey: toBase64Url(x25519.getPublicKey(privateKey)) };
}

export function createIdentity(random: RandomBytes): Identity {
  return identityFromSeed(random(KEY_BYTES));
}

/** X25519 with a low-order public key gives an all-zero secret; noble refuses it. */
function sharedSecret(privateKey: Uint8Array, publicKey: string): Uint8Array {
  try {
    return x25519.getSharedSecret(privateKey, fromBase64Url(publicKey));
  } catch {
    throw new DecryptError();
  }
}

// ---------------------------------------------------------------------------
// Recovery code and linking another device
// ---------------------------------------------------------------------------

/** Crockford's alphabet: no I, L, O or U, so a code read off paper is not misread. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 28;

/** 140 random bits as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`. */
export function createRecoveryCode(random: RandomBytes): string {
  // 256 is a multiple of 32, so the low five bits are uniform.
  const chars = [...random(CODE_LENGTH)].map((byte) => CODE_ALPHABET[byte & 31]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/** The code's 28 characters with look-alikes corrected, or null when it cannot be one. */
export function normalizeRecoveryCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === CODE_LENGTH && [...code].every((char) => CODE_ALPHABET.includes(char)) ? code : null;
}

function recoveryKey(code: string, userId: string): Uint8Array {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) throw new DecryptError();
  // 140 random bits cannot be guessed offline, so no slow password hash is needed.
  return derive(utf8Encode(normalized), 'recovery', utf8Encode(userId));
}

export function sealSeedForRecovery(seed: Uint8Array, code: string, userId: string, random: RandomBytes): string {
  return toBase64Url(seal(recoveryKey(code, userId), seed, context('recovery', userId), random));
}

/** Throws `DecryptError` for a wrong code. */
export function openRecoverySeed(blob: string, code: string, userId: string): Uint8Array {
  return open(recoveryKey(code, userId), decodeOrThrow(blob), context('recovery', userId));
}

function decodeOrThrow(text: string): Uint8Array {
  try {
    return fromBase64Url(text);
  } catch {
    throw new DecryptError();
  }
}

/** The one-time key pair a new device shows while it waits for approval. */
export function createLinkKey(random: RandomBytes): { privateKey: Uint8Array; publicKey: string } {
  const privateKey = random(KEY_BYTES);
  return { privateKey, publicKey: toBase64Url(x25519.getPublicKey(privateKey)) };
}

/** True for the one way to write a public key. Others would work as the same key but give other digits. */
export function isCanonicalKey(publicKey: string): boolean {
  let bytes: Uint8Array;
  try {
    bytes = fromBase64Url(publicKey);
  } catch {
    return false;
  }
  if (bytes.length !== KEY_BYTES || toBase64Url(bytes) !== publicKey || bytes[31] > 0x7f) return false;
  // The last 19 values below 2^255 repeat the first 19 of the field.
  return !(bytes[31] === 0x7f && bytes[0] >= 0xed && bytes.subarray(1, 31).every((byte) => byte === 0xff));
}

/**
 * Thirty digits both devices show for one link request. The person compares them, which is what
 * stops a server from slipping in its own key on either side: they cover the key the seed is sealed
 * to and the account key the new device will insist on. Throws `DecryptError` for a malformed key.
 */
export function linkCheckCode(linkPublicKey: string, accountPublicKey: string, userId: string): string {
  if (!isCanonicalKey(linkPublicKey) || !isCanonicalKey(accountPublicKey)) throw new DecryptError();
  return thirtyDigits(sha256(context('link-check', linkPublicKey, accountPublicKey, userId)));
}

/** Seals the account's seed to a new device. Returns the ephemeral public key and the box, joined by a dot. */
export function sealSeedForLink(seed: Uint8Array, linkPublicKey: string, userId: string, random: RandomBytes): string {
  const ephemeral = createLinkKey(random);
  const key = derive(sharedSecret(ephemeral.privateKey, linkPublicKey), 'link', utf8Encode(`${ephemeral.publicKey}.${linkPublicKey}`));
  return `${ephemeral.publicKey}.${toBase64Url(seal(key, seed, context('link', userId), random))}`;
}

/** `accountPublicKey` is the one the digits were made with. Any other account's seed is refused. */
export function openLinkSeed(
  box: string, link: { privateKey: Uint8Array; publicKey: string }, accountPublicKey: string, userId: string,
): Uint8Array {
  const [ephemeral, sealed, extra] = box.split('.');
  if (!ephemeral || !sealed || extra !== undefined) throw new DecryptError();
  const key = derive(sharedSecret(link.privateKey, ephemeral), 'link', utf8Encode(`${ephemeral}.${link.publicKey}`));
  const seed = open(key, decodeOrThrow(sealed), context('link', userId));
  if (seed.length !== KEY_BYTES || identityFromSeed(seed).publicKey !== accountPublicKey) throw new DecryptError();
  return seed;
}

// ---------------------------------------------------------------------------
// Conversation keys
// ---------------------------------------------------------------------------

export function createConversationKey(random: RandomBytes): Uint8Array {
  return random(KEY_BYTES);
}

/** A client-made id: conversations and messages are named before they are sent, so a retry never duplicates. */
export function createId(random: RandomBytes): string {
  const bytes = Uint8Array.from(random(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export interface EnvelopeContext {
  conversationId: string;
  epoch: number;
  senderId: string;
  senderPublicKey: string;
  recipientId: string;
  recipientPublicKey: string;
}

function envelopeAad(c: EnvelopeContext): Uint8Array {
  return context('envelope', c.conversationId, c.epoch, c.senderId, c.senderPublicKey, c.recipientId, c.recipientPublicKey);
}

/**
 * Seals a conversation key to one member. The key comes from both identities (static X25519), so
 * opening it also proves who sealed it.
 */
export function sealConversationKey(
  conversationKey: Uint8Array, senderPrivateKey: Uint8Array, envelope: EnvelopeContext, random: RandomBytes,
): string {
  const key = derive(sharedSecret(senderPrivateKey, envelope.recipientPublicKey), 'envelope');
  return toBase64Url(seal(key, conversationKey, envelopeAad(envelope), random));
}

export function openConversationKey(sealed: string, recipientPrivateKey: Uint8Array, envelope: EnvelopeContext): Uint8Array {
  const key = derive(sharedSecret(recipientPrivateKey, envelope.senderPublicKey), 'envelope');
  const opened = open(key, decodeOrThrow(sealed), envelopeAad(envelope));
  if (opened.length !== KEY_BYTES) throw new DecryptError();
  return opened;
}

// ---------------------------------------------------------------------------
// What a conversation holds
// ---------------------------------------------------------------------------

export interface MessageContext {
  conversationId: string;
  epoch: number;
  senderId: string;
  messageId: string;
}

const messageAad = (c: MessageContext) => context('message', c.conversationId, c.epoch, c.senderId, c.messageId);

export function encryptMessage(conversationKey: Uint8Array, body: unknown, message: MessageContext, random: RandomBytes): string {
  return sealJson(derive(conversationKey, 'message'), body, messageAad(message), random);
}

/** Validate the result with `messageBodySchema`. */
export function decryptMessage(conversationKey: Uint8Array, ciphertext: string, message: MessageContext): unknown {
  return openJson(derive(conversationKey, 'message'), ciphertext, messageAad(message));
}

/** A group's name. It is sealed again under the new key whenever the epoch moves. */
export function encryptTitle(conversationKey: Uint8Array, title: string, conversationId: string, epoch: number, random: RandomBytes): string {
  return sealJson(derive(conversationKey, 'title'), title, context('title', conversationId, epoch), random);
}

export function decryptTitle(conversationKey: Uint8Array, ciphertext: string, conversationId: string, epoch: number): string {
  const title = openJson(derive(conversationKey, 'title'), ciphertext, context('title', conversationId, epoch));
  if (typeof title !== 'string') throw new DecryptError();
  return title;
}

export interface ReactionContext {
  messageId: string;
  userId: string;
}

/**
 * Names one person's one emoji on one message. The server can refuse a duplicate without learning
 * which emoji it is.
 */
export function reactionId(conversationKey: Uint8Array, emoji: string, { messageId, userId }: ReactionContext): string {
  return toBase64Url(derive(conversationKey, 'reaction-id', context('reaction-id', messageId, userId, emoji)).subarray(0, 18));
}

export function encryptReaction(conversationKey: Uint8Array, emoji: string, reaction: ReactionContext, random: RandomBytes): string {
  return sealJson(derive(conversationKey, 'reaction'), emoji, context('reaction', reaction.messageId, reaction.userId), random);
}

export function decryptReaction(conversationKey: Uint8Array, ciphertext: string, reaction: ReactionContext): string {
  const emoji = openJson(derive(conversationKey, 'reaction'), ciphertext, context('reaction', reaction.messageId, reaction.userId));
  if (typeof emoji !== 'string' || emoji.length === 0 || emoji.length > 32) throw new DecryptError();
  return emoji;
}

export interface CallContext {
  conversationId: string;
  epoch: number;
  callId: string;
  fromUserId: string;
  /** The device that joined, so another of the sender's devices cannot be confused with it. */
  fromDeviceId: string;
  toUserId: string;
}

const callAad = (c: CallContext) =>
  context('call', c.conversationId, c.epoch, c.callId, c.fromUserId, c.fromDeviceId, c.toUserId);

/**
 * Session descriptions and ICE candidates. Sealing the description protects the DTLS fingerprint in
 * it, so nobody between the callers, the relay included, can take over the media.
 */
export function encryptCallSignal(conversationKey: Uint8Array, signal: unknown, call: CallContext, random: RandomBytes): string {
  return sealJson(derive(conversationKey, 'call'), signal, callAad(call), random);
}

export function decryptCallSignal(conversationKey: Uint8Array, ciphertext: string, call: CallContext): unknown {
  return openJson(derive(conversationKey, 'call'), ciphertext, callAad(call));
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** Every photo, GIF and voice note has its own key, which travels inside the encrypted message. */
export function encryptMedia(bytes: Uint8Array, random: RandomBytes): { key: string; sealed: Uint8Array } {
  const key = random(KEY_BYTES);
  return { key: toBase64Url(key), sealed: seal(key, bytes, context('media'), random) };
}

export function decryptMedia(sealed: Uint8Array, key: string): Uint8Array {
  const raw = decodeOrThrow(key);
  if (raw.length !== KEY_BYTES) throw new DecryptError();
  return open(raw, sealed, context('media'));
}

/** Bytes `encryptMedia` adds: format, nonce and tag. */
export const MEDIA_OVERHEAD_BYTES = 1 + NONCE_BYTES + 16;

// ---------------------------------------------------------------------------
// Security code
// ---------------------------------------------------------------------------

/**
 * Thirty digits two people can compare to know the server gave each the other's real key. Both see
 * the same code.
 */
export function safetyCode(a: { userId: string; publicKey: string }, b: { userId: string; publicKey: string }): string {
  const [first, second] = a.userId < b.userId ? [a, b] : [b, a];
  return thirtyDigits(sha256(context('safety', first.userId, first.publicKey, second.userId, second.publicKey)));
}

/** Bind a phone-approved login to its request as well as the account. */
export function sealDeviceSeed(seed: Uint8Array, publicKey: string, id: string, userId: string, random: RandomBytes): string {
  const ephemeral = createLinkKey(random);
  const salt = utf8Encode(`${ephemeral.publicKey}.${publicKey}`);
  const key = derive(sharedSecret(ephemeral.privateKey, publicKey), 'signin', salt);
  return `${ephemeral.publicKey}.${toBase64Url(seal(key, seed, context('signin', id, userId), random))}`;
}

export function openDeviceSeed(packet: string, link: ReturnType<typeof createLinkKey>, id: string, userId: string, accountKey: string): Uint8Array {
  const [sender, sealed, extra] = packet.split('.');
  if (!sender || !sealed || extra !== undefined) throw new DecryptError();
  const salt = utf8Encode(`${sender}.${link.publicKey}`);
  const key = derive(sharedSecret(link.privateKey, sender), 'signin', salt);
  const seed = open(key, decodeOrThrow(sealed), context('signin', id, userId));
  if (seed.length !== KEY_BYTES || identityFromSeed(seed).publicKey !== accountKey) throw new DecryptError();
  return seed;
}
