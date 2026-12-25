import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as social from '../social';

const random: social.RandomBytes = (length) => webcrypto.getRandomValues(new Uint8Array(length));
const flip = (sealed: string) => {
  const bytes = social.fromBase64Url(sealed);
  bytes[bytes.length - 1] ^= 1;
  return social.toBase64Url(bytes);
};

describe('bytes', () => {
  it('round-trips every length and refuses anything that is not base64url', () => {
    for (let length = 0; length < 70; length++) {
      const bytes = random(length);
      const text = social.toBase64Url(bytes);
      expect(text).toBe(Buffer.from(bytes).toString('base64url'));
      expect(social.fromBase64Url(text)).toEqual(bytes);
    }
    for (const bad of ['a', 'ab=', 'a+/b', 'ab c', 'é']) expect(() => social.fromBase64Url(bad)).toThrow();
  });

  it('encodes text exactly as the platform does', () => {
    const text = 'नमस्ते 👋🏽 café 👨‍👩‍👧 \u0000 end';
    expect(Buffer.from(social.utf8Encode(text)).equals(Buffer.from(text, 'utf8'))).toBe(true);
    expect(social.utf8Decode(social.utf8Encode(text))).toBe(text);
    expect(social.utf8Decode(social.utf8Encode('a\ud800b'))).toBe('a\ufffdb');
  });
});

describe('identity', () => {
  it('rebuilds the same identity from the seed', () => {
    const identity = social.createIdentity(random);
    expect(social.identityFromSeed(identity.seed).publicKey).toBe(identity.publicKey);
    expect(social.createIdentity(random).publicKey).not.toBe(identity.publicKey);
  });

  it('opens the seed with the recovery code however it is typed, and with no other code or account', () => {
    const { seed } = social.createIdentity(random);
    const code = social.createRecoveryCode(random);
    expect(code).toMatch(/^(?:[0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
    const blob = social.sealSeedForRecovery(seed, code, 'u1', random);
    expect(social.openRecoverySeed(blob, code, 'u1')).toEqual(seed);
    const sloppy = ` ${code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')} `;
    expect(social.openRecoverySeed(blob, sloppy, 'u1')).toEqual(seed);
    expect(() => social.openRecoverySeed(blob, code, 'u2')).toThrow(social.DecryptError);
    expect(() => social.openRecoverySeed(blob, social.createRecoveryCode(random), 'u1')).toThrow(social.DecryptError);
    expect(() => social.openRecoverySeed(blob, 'nope', 'u1')).toThrow(social.DecryptError);
    expect(() => social.openRecoverySeed(flip(blob), code, 'u1')).toThrow(social.DecryptError);
  });

  it('hands the seed to an approved device only', () => {
    const { seed, publicKey } = social.createIdentity(random);
    const link = social.createLinkKey(random);
    const box = social.sealSeedForLink(seed, link.publicKey, 'u1', random);
    expect(social.openLinkSeed(box, link, publicKey, 'u1')).toEqual(seed);
    expect(() => social.openLinkSeed(box, social.createLinkKey(random), publicKey, 'u1')).toThrow(social.DecryptError);
    expect(() => social.openLinkSeed(box, link, publicKey, 'u2')).toThrow(social.DecryptError);
    expect(() => social.openLinkSeed('nonsense', link, publicKey, 'u1')).toThrow(social.DecryptError);
  });

  it('refuses a seed of another account, whoever sealed it', () => {
    const { publicKey } = social.createIdentity(random);
    const link = social.createLinkKey(random);
    const box = social.sealSeedForLink(social.createIdentity(random).seed, link.publicKey, 'u1', random);
    expect(() => social.openLinkSeed(box, link, publicKey, 'u1')).toThrow(social.DecryptError);
  });

  it('shows digits that change with either key and with the person', () => {
    const [link, account, other] = [1, 2, 3].map(() => social.createLinkKey(random).publicKey);
    const code = social.linkCheckCode(link, account, 'u1');
    expect(code).toMatch(/^\d{5}( \d{5}){5}$/);
    expect(social.linkCheckCode(link, account, 'u1')).toBe(code);
    for (const [linkKey, accountKey, userId] of [[other, account, 'u1'], [link, other, 'u1'], [link, account, 'u2'], [account, link, 'u1']]) {
      expect(social.linkCheckCode(linkKey, accountKey, userId)).not.toBe(code);
    }
  });

  it('takes each key in one spelling only', () => {
    const account = social.createIdentity(random).publicKey;
    const bytes = social.fromBase64Url(social.createLinkKey(random).publicKey);
    const highBit = Uint8Array.from(bytes);
    highBit[31] |= 0x80;
    const aboveField = new Uint8Array(32).fill(0xff);
    aboveField[0] = 0xed;
    aboveField[31] = 0x7f;
    for (const key of [social.toBase64Url(highBit), social.toBase64Url(aboveField), social.toBase64Url(bytes.subarray(1)), 'no key', '']) {
      expect(() => social.linkCheckCode(key, account, 'u1')).toThrow(social.DecryptError);
      expect(() => social.linkCheckCode(account, key, 'u1')).toThrow(social.DecryptError);
    }
  });
});

describe('conversation keys', () => {
  const alice = social.createIdentity(random);
  const bob = social.createIdentity(random);
  const eve = social.createIdentity(random);
  const envelope: social.EnvelopeContext = {
    conversationId: 'c1', epoch: 1,
    senderId: 'alice', senderPublicKey: alice.publicKey, recipientId: 'bob', recipientPublicKey: bob.publicKey,
  };

  it('reaches the member it was sealed to and nobody else', () => {
    const key = social.createConversationKey(random);
    const sealed = social.sealConversationKey(key, alice.privateKey, envelope, random);
    expect(social.openConversationKey(sealed, bob.privateKey, envelope)).toEqual(key);
    expect(() => social.openConversationKey(sealed, eve.privateKey, envelope)).toThrow(social.DecryptError);
  });

  it('refuses a key the server moved or attributed to someone else', () => {
    const sealed = social.sealConversationKey(social.createConversationKey(random), alice.privateKey, envelope, random);
    for (const change of [{ conversationId: 'c2' }, { epoch: 2 }, { senderId: 'eve' }, { recipientId: 'eve' }, { senderPublicKey: eve.publicKey }]) {
      expect(() => social.openConversationKey(sealed, bob.privateKey, { ...envelope, ...change })).toThrow(social.DecryptError);
    }
    // Eve can seal a key to Bob, but not as Alice.
    const forged = social.sealConversationKey(social.createConversationKey(random), eve.privateKey, envelope, random);
    expect(() => social.openConversationKey(forged, bob.privateKey, envelope)).toThrow(social.DecryptError);
  });

  it('refuses a public key that would make the secret predictable', () => {
    const zero = social.toBase64Url(new Uint8Array(32));
    expect(() => social.sealConversationKey(random(32), alice.privateKey, { ...envelope, recipientPublicKey: zero }, random)).toThrow();
  });
});

describe('content', () => {
  const key = social.createConversationKey(random);
  const context: social.MessageContext = { conversationId: 'c1', epoch: 3, senderId: 'alice', messageId: 'm1' };

  it('opens a message only where it was written', () => {
    const body = { v: 1, text: 'see you at 6 🔥' };
    const sealed = social.encryptMessage(key, body, context, random);
    expect(social.messageBodySchema.parse(social.decryptMessage(key, sealed, context))).toEqual(body);
    for (const change of [{ conversationId: 'c2' }, { epoch: 4 }, { senderId: 'bob' }, { messageId: 'm2' }]) {
      expect(() => social.decryptMessage(key, sealed, { ...context, ...change })).toThrow(social.DecryptError);
    }
    expect(() => social.decryptMessage(key, flip(sealed), context)).toThrow(social.DecryptError);
    expect(() => social.decryptMessage(random(32), sealed, context)).toThrow(social.DecryptError);
    expect(() => social.decryptMessage(key, 'AAAA', context)).toThrow(social.DecryptError);
  });

  it('hides how long a short message is and never repeats itself', () => {
    const lengths = ['', 'k', 'ok', 'on my way'].map((text) => social.encryptMessage(key, { v: 1, text }, context, random).length);
    expect(new Set(lengths).size).toBe(1);
    expect(social.encryptMessage(key, 'a', context, random)).not.toBe(social.encryptMessage(key, 'a', context, random));
  });

  it('keeps titles, reactions and call signals apart', () => {
    const title = social.encryptTitle(key, 'Gym crew', 'c1', 3, random);
    expect(social.decryptTitle(key, title, 'c1', 3)).toBe('Gym crew');
    expect(() => social.decryptTitle(key, title, 'c2', 3)).toThrow(social.DecryptError);

    const reaction = { messageId: 'm1', userId: 'bob' };
    const sealed = social.encryptReaction(key, '🔥', reaction, random);
    expect(social.decryptReaction(key, sealed, reaction)).toBe('🔥');
    expect(() => social.decryptReaction(key, sealed, { ...reaction, userId: 'eve' })).toThrow(social.DecryptError);
    const id = social.reactionId(key, '🔥', reaction);
    expect(social.reactionIdSchema.parse(id)).toBe(social.reactionId(key, '🔥', reaction));
    expect(id).not.toBe(social.reactionId(key, '👍', reaction));
    expect(id).not.toBe(social.reactionId(key, '🔥', { ...reaction, userId: 'eve' }));

    const call = { conversationId: 'c1', epoch: 3, callId: 'k1', fromUserId: 'alice', fromDeviceId: 'phone', toUserId: 'bob' };
    const signal = { type: 'media', audio: true, video: false } as const;
    const data = social.encryptCallSignal(key, signal, call, random);
    expect(social.callSignalSchema.parse(social.decryptCallSignal(key, data, call))).toEqual(signal);
    expect(() => social.decryptCallSignal(key, data, { ...call, fromDeviceId: 'other' })).toThrow(social.DecryptError);
  });

  it('gives every file its own key', () => {
    const bytes = random(5_000);
    const { key: fileKey, sealed } = social.encryptMedia(bytes, random);
    expect(sealed.length).toBe(bytes.length + social.MEDIA_OVERHEAD_BYTES);
    expect(social.decryptMedia(sealed, fileKey)).toEqual(bytes);
    expect(() => social.decryptMedia(sealed, social.encryptMedia(bytes, random).key)).toThrow(social.DecryptError);
    expect(() => social.decryptMedia(sealed.subarray(0, 100), fileKey)).toThrow(social.DecryptError);
  });

  it('shows both people the same security code until a key changes', () => {
    const a = { userId: 'a', publicKey: social.createIdentity(random).publicKey };
    const b = { userId: 'b', publicKey: social.createIdentity(random).publicKey };
    expect(social.safetyCode(a, b)).toBe(social.safetyCode(b, a));
    expect(social.safetyCode(a, b)).toMatch(/^\d{5}(?: \d{5}){5}$/);
    expect(social.safetyCode(a, b)).not.toBe(social.safetyCode(a, { ...b, publicKey: a.publicKey }));
  });
});

describe('schemas', () => {
  it('accepts plain usernames only', () => {
    for (const good of ['san', 'San.Jaya_9', 'a1b']) expect(social.usernameSchema.safeParse(good).success).toBe(true);
    for (const bad of ['ab', '.san', 'san_', 'a..b', 'a b c', 'ünal', 'x'.repeat(21), 'a/b']) expect(social.usernameSchema.safeParse(bad).success).toBe(false);
    expect(social.usernameSchema.parse(' SanJaya ')).toBe('sanjaya');
  });

  it('refuses a remote address where a picture preview belongs', () => {
    const media = { id: 'x', kind: 'photo', key: social.toBase64Url(new Uint8Array(32)), mime: 'image/webp', bytes: 10 };
    const body = (blur: string) => ({ v: 1, text: '', media: [{ ...media, blur }] });
    expect(social.messageBodySchema.safeParse(body('data:image/webp;base64,AAAA')).success).toBe(true);
    expect(social.messageBodySchema.safeParse(body('https://evil.example/x.webp')).success).toBe(false);
    expect(social.messageBodySchema.safeParse(body('data:image/svg+xml;base64,AAAA')).success).toBe(false);
  });
});
