import { z } from 'zod';
import { DUEL_RANGES } from './duel';
import { MEDIA_MAX_SEALED_BYTES, REPORT_REASONS, SOCIAL_LIMITS } from './types';
import type { CallSignal, MessageBody } from './types';

const socialIdSchema = z.string().min(1).max(128);
/** Conversations, messages and calls are named by the client, so only a UUID will do. */
const clientIdSchema = z.uuid();
const base64Url = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
/** 32 bytes. */
const publicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const sealedKeySchema = base64Url(200);
const titleCiphertextSchema = base64Url(1_000);
const seqSchema = z.number().int().min(0).max(2_147_483_647);
const epochSchema = z.number().int().min(1).max(1_000_000);

/** Lowercase letters, digits, dots and underscores; starts and ends with a letter or digit. */
export const usernameSchema = z.string().trim().toLowerCase()
  .min(SOCIAL_LIMITS.usernameMin).max(SOCIAL_LIMITS.usernameMax)
  .regex(/^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/, 'Use letters, numbers, dots and underscores')
  .refine((name) => !/[._]{2}/.test(name), 'Dots and underscores cannot repeat');

/** Characters that draw nothing or turn text around, so one name can look like another. */
const HIDDEN: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x61c, 0x61c], [0x115f, 0x1160], [0x180e, 0x180e], [0x200b, 0x200b],
  [0x200e, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
  [0xfff9, 0xfffb], [0xe0000, 0xe007f],
];

/** A display name with only what can be seen, on one line. */
export function cleanName(name: string): string {
  const seen = [...name.replace(/\s+/g, ' ')].filter((char) => {
    const code = char.codePointAt(0)!;
    return !HIDDEN.some(([from, to]) => code >= from && code <= to);
  });
  // Nepali, Persian and joined emoji need the two joiners. Beside Latin letters they only hide.
  const isPlain = (char: string | undefined) => char === undefined || char < '\u0250';
  return seen
    .filter((char, i) => (char !== '\u200c' && char !== '\u200d') || !(isPlain(seen[i - 1]) || isPlain(seen[i + 1])))
    .join('')
    .trim();
}

export const profileInputSchema = z.strictObject({
  username: usernameSchema.optional(),
  name: z.string().transform(cleanName).pipe(z.string().min(1).max(SOCIAL_LIMITS.displayName)).optional(),
  bio: z.string().trim().max(SOCIAL_LIMITS.bio).nullable().optional(),
  /** A key returned by the avatar upload; null goes back to the account's photo. */
  avatarKey: z.string().min(1).max(200).nullable().optional(),
  readReceipts: z.boolean().optional(),
  showOnline: z.boolean().optional(),
});

export const avatarUploadSchema = z.strictObject({
  mime: z.enum(['image/webp', 'image/jpeg']),
  sizeBytes: z.number().int().positive().max(60_000),
});

export const identityInputSchema = z.strictObject({
  publicKey: publicKeySchema,
  recovery: base64Url(400),
  /** The version this replaces; 0 for the first key. Guards against two devices setting up at once. */
  replacesVersion: z.number().int().min(0),
});

export const linkInputSchema = z.strictObject({ publicKey: publicKeySchema, name: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}\p{Cf}]+$/u).optional() });
export const linkApprovalSchema = z.strictObject({ box: z.string().min(1).max(400).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/) });

export const personQuerySchema = z.strictObject({ username: usernameSchema });
export const friendInputSchema = z.strictObject({ userId: socialIdSchema });
export const reportInputSchema = z.strictObject({
  userId: socialIdSchema.optional(),
  /** `GlobalStepRow.report`: a stranger on the step list, whose id nobody is told. */
  row: z.string().max(400).regex(/^[A-Za-z0-9_-]+$/).optional(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(1_000).optional(),
}).refine(({ userId, row }) => (userId === undefined) !== (row === undefined), 'Say who this is about');

const envelopeSchema = z.strictObject({ userId: socialIdSchema, recipientPublicKey: publicKeySchema, sealed: sealedKeySchema });
export const epochInputSchema = z.strictObject({
  epoch: epochSchema,
  envelopes: z.array(envelopeSchema).min(1).max(SOCIAL_LIMITS.groupMembers),
  titleCiphertext: titleCiphertextSchema.nullable(),
});

export const conversationInputSchema = z.strictObject({
  id: clientIdSchema,
  kind: z.enum(['dm', 'group']),
  /** Everyone but the caller. */
  memberIds: z.array(socialIdSchema).min(1).max(SOCIAL_LIMITS.groupMembers - 1),
  keys: epochInputSchema.extend({ epoch: z.literal(1) }),
}).refine((input) => input.kind === 'group' || input.memberIds.length === 1, 'A direct chat has one other person');

export const conversationPatchSchema = z.strictObject({
  muted: z.boolean().optional(),
  /** The caller's own switch. */
  compare: z.boolean().optional(),
  title: z.strictObject({ epoch: epochSchema, ciphertext: titleCiphertextSchema.nullable() }).optional(),
});

/** `before` is the `next` of an earlier page. */
export const conversationsQuerySchema = z.strictObject({ before: z.string().regex(/^\d{1,18}_[A-Za-z0-9_-]{1,128}$/).optional() });
/** Keys of epochs below `before`. */
export const keysQuerySchema = z.strictObject({ before: z.coerce.number().int().min(1).max(1_000_000).optional() });

export const membersInputSchema = z.strictObject({
  userIds: z.array(socialIdSchema).min(1).max(SOCIAL_LIMITS.groupMembers - 1),
  keys: epochInputSchema,
});
export const memberRemovalSchema = z.strictObject({ keys: epochInputSchema });
export const roleInputSchema = z.strictObject({ role: z.enum(['admin', 'member']) });

export const messagesQuerySchema = z.strictObject({
  /** Older than this seq, newest first in the page. */
  before: z.coerce.number().int().min(1).optional(),
  /** Everything changed after this rev, oldest change first. */
  sinceRev: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
}).refine((query) => query.before === undefined || query.sinceRev === undefined, 'Use before or sinceRev, not both');

const sealedBodySchema = base64Url(SOCIAL_LIMITS.messageCiphertext);
export const messageInputSchema = z.strictObject({
  id: clientIdSchema,
  epoch: epochSchema,
  ciphertext: sealedBodySchema,
  /** Uploaded files this message carries, so they live and die with it. */
  mediaIds: z.array(socialIdSchema).max(SOCIAL_LIMITS.mediaPerMessage).default([]),
});
export const messageEditSchema = z.strictObject({ epoch: epochSchema, ciphertext: sealedBodySchema });
export const reactionInputSchema = z.strictObject({ epoch: epochSchema, ciphertext: base64Url(400) });
export const reactionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{24}$/);

export const receiptsInputSchema = z.strictObject({
  receipts: z.array(z.strictObject({
    conversationId: clientIdSchema,
    deliveredSeq: seqSchema.optional(),
    seenSeq: seqSchema.optional(),
  })).min(1).max(100),
});

export const mediaUploadSchema = z.strictObject({
  conversationId: clientIdSchema,
  /** Of the sealed file. */
  sizeBytes: z.number().int().positive().max(MEDIA_MAX_SEALED_BYTES),
});

export const duelQuerySchema = z.strictObject({ range: z.enum(DUEL_RANGES).default('week'), dateKey: z.iso.date() });

const deviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const callInputSchema = z.strictObject({
  id: clientIdSchema, conversationId: clientIdSchema, deviceId: deviceIdSchema, video: z.boolean(),
});
export const callDeviceSchema = z.strictObject({ deviceId: deviceIdSchema });
export const liveInputSchema = z.strictObject({ deviceId: deviceIdSchema });
export const pushInputSchema = z.strictObject({
  token: z.string().min(1).max(4_096), platform: z.enum(['android', 'ios']), deviceId: deviceIdSchema,
});
export const gifQuerySchema = z.strictObject({ q: z.string().trim().max(60).default('') });
export const gifPageQuerySchema = z.strictObject({ url: z.string().trim().max(1_000) });

// ---------------------------------------------------------------------------
// Decrypted content. It comes from another person's client, so it is checked like any other input.
// ---------------------------------------------------------------------------

const mediaRefSchema = z.object({
  id: socialIdSchema,
  kind: z.enum(['photo', 'gif', 'voice']),
  key: publicKeySchema,
  mime: z.enum(['image/webp', 'image/jpeg', 'image/png', 'image/gif', 'audio/mp4', 'audio/aac', 'audio/webm']),
  bytes: z.number().int().positive().max(MEDIA_MAX_SEALED_BYTES),
  width: z.number().int().positive().max(8_192).optional(),
  height: z.number().int().positive().max(8_192).optional(),
  // Only an inline picture: anything else could make the reader's device call out.
  blur: z.string().max(2_000).regex(/^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/).optional(),
  seconds: z.number().min(0).max(3_600).optional(),
  waveform: z.array(z.number().int().min(0).max(31)).max(48).optional(),
});

/** Unknown keys are dropped, so a newer client can add some. */
export const messageBodySchema: z.ZodType<MessageBody> = z.object({
  v: z.literal(1),
  text: z.string().max(SOCIAL_LIMITS.messageText),
  media: z.array(mediaRefSchema).max(SOCIAL_LIMITS.mediaPerMessage).optional(),
  replyTo: z.object({
    id: socialIdSchema,
    senderId: socialIdSchema,
    text: z.string().max(200),
    media: z.enum(['photo', 'gif', 'voice']).optional(),
  }).optional(),
});

const signalStamp = { n: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(), toDeviceId: z.string().max(200).optional() };
export const callSignalSchema: z.ZodType<CallSignal> = z.discriminatedUnion('type', [
  z.object({
    ...signalStamp,
    type: z.literal('description'),
    description: z.object({ type: z.enum(['offer', 'answer', 'rollback', 'pranswer']), sdp: z.string().max(40_000) }),
  }),
  z.object({
    ...signalStamp,
    type: z.literal('candidate'),
    candidate: z.object({
      candidate: z.string().max(2_000),
      sdpMid: z.string().max(64).nullable(),
      sdpMLineIndex: z.number().int().min(0).max(64).nullable(),
    }).nullable(),
  }),
  z.object({ ...signalStamp, type: z.literal('media'), audio: z.boolean(), video: z.boolean() }),
]);

const passSchema = z.string().min(1).max(8_000);
/** Checked by the live Worker on every frame a client sends. */
export const liveClientEventSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('typing'), pass: passSchema, on: z.boolean() }),
  z.strictObject({ t: z.literal('watch'), passes: z.array(passSchema).max(100) }),
  z.strictObject({ t: z.literal('activity'), active: z.boolean() }),
  z.strictObject({
    t: z.literal('signal'), pass: passSchema, callId: clientIdSchema, epoch: epochSchema,
    toUserId: socialIdSchema, toDeviceId: deviceIdSchema, data: base64Url(80_000),
  }),
]);
