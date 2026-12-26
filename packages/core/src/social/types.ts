/** DTOs of every `/api/social` route and of the live socket. docs/social.md describes both. */
import type { DuelLine, DuelRange } from './duel';

// ---------------------------------------------------------------------------
// Limits, shared so clients can check before they send
// ---------------------------------------------------------------------------

export const SOCIAL_LIMITS = {
  usernameMin: 3,
  usernameMax: 20,
  displayName: 40,
  bio: 120,
  friends: 500,
  groupMembers: 32,
  groupTitle: 60,
  /** Characters in one message before encryption. */
  messageText: 4_000,
  /** Base64url characters the server accepts for one sealed message. */
  messageCiphertext: 48_000,
  mediaPerMessage: 10,
  reactionsPerPerson: 12,
  /** People in one call. Every phone sends to every other, so more would overheat them. */
  callMembers: 6,
  callRingSeconds: 45,
} as const;

/** What a picture is squeezed to on the device before it is encrypted. */
export const MEDIA_LIMITS = {
  photo: { maxEdge: 1280, targetBytes: 120_000, maxBytes: 300_000 },
  gif: { maxEdge: 480, targetBytes: 600_000, maxBytes: 1_500_000 },
  voice: { bitRate: 24_000, maxSeconds: 300, maxBytes: 1_200_000 },
  avatar: { maxEdge: 320, targetBytes: 20_000, maxBytes: 60_000 },
  /** Per account and across everyone. Both stay inside R2's free tier beside Documents. */
  userBytes: 150_000_000,
  globalBytes: 1_500_000_000,
} as const;

/** Largest object the live Worker stores: the largest file plus its encryption overhead, rounded up. */
export const MEDIA_MAX_SEALED_BYTES = 1_600_000;

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** Everything one person may learn about another. Never their email, goals or check-ins. */
export interface SocialPerson {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
  bio: string | null;
  /** Null until they finish setting up messages. */
  publicKey: string | null;
  keyVersion: number;
}

export interface SocialProfile extends SocialPerson {
  readReceipts: boolean;
  /** Shows when this person is online and typing. Off hides others' status from them as well. */
  showOnline: boolean;
}

export interface SocialMe {
  /** Null until a username is chosen. */
  profile: SocialProfile | null;
  /** The name and photo to start from, from the account. */
  suggested: { name: string; avatarUrl: string | null; username: string };
  /** Whether a sealed seed is stored, so a new device can offer the recovery code. */
  hasRecovery: boolean;
  /** Friend requests waiting plus unread conversations that are not muted. */
  badge: number;
}

export type FriendState = 'none' | 'incoming' | 'outgoing' | 'friends' | 'blocked';

export interface FriendsList {
  friends: SocialPerson[];
  incoming: SocialPerson[];
  outgoing: SocialPerson[];
}

export const REPORT_REASONS = ['spam', 'harassment', 'inappropriate', 'impersonation', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

export type ConversationKind = 'dm' | 'group';

export interface ConversationMember {
  person: SocialPerson;
  role: 'admin' | 'member';
  /** Highest message seq this person's devices hold. */
  deliveredSeq: number;
  /** Highest seq they have read; equals 0 when either side has read receipts off. */
  seenSeq: number;
  /** They let this conversation compare graphs. */
  compare: boolean;
}

export interface Conversation {
  id: string;
  kind: ConversationKind;
  /** Sealed with `encryptTitle` under `titleEpoch`; null for a DM or an unnamed group. */
  titleCiphertext: string | null;
  titleEpoch: number | null;
  /** The epoch new messages must use. */
  epoch: number;
  /** Set when someone left or replaced their identity. Move the epoch before sending. */
  needsRotation: boolean;
  lastSeq: number;
  /** Rises on every change to any message here. Pass the highest you hold to `sinceRev`. */
  rev: number;
  /** Current members, the caller included. */
  members: ConversationMember[];
  /** Newest message, deleted ones included. An unusually large one comes with `ciphertext: null` and no reactions. */
  lastMessage: SocialMessage | null;
  /** Other people's messages past the caller's own seen position. */
  unread: number;
  muted: boolean;
  /** An ongoing call to join. */
  call: CallSummary | null;
  updatedAt: string;
}

/** `GET /conversations`. A conversation is only gone once `hasMore` is false or its own address says 404. */
export interface ConversationPage {
  /** Newest first. */
  conversations: Conversation[];
  hasMore: boolean;
  /** Pass it as `before` for the next page. Null on the last one. */
  next: string | null;
}

/** `GET /conversations/{id}/keys`. */
export interface KeyPage {
  /** Oldest first: the newest there are, or the newest below `before`. */
  keys: KeyEnvelope[];
  /** Older ones exist. Pass the first key's epoch as `before`. */
  hasMore: boolean;
}

/** One sealed conversation key, addressed to the caller. */
export interface KeyEnvelope {
  epoch: number;
  senderId: string;
  /** The sealing person's public key at the time. */
  senderPublicKey: string;
  /** The caller's public key it was sealed to. */
  recipientPublicKey: string;
  sealed: string;
}

export interface EnvelopeInput {
  userId: string;
  recipientPublicKey: string;
  sealed: string;
}

/** A complete new epoch: exactly one envelope for every member it leaves in the conversation. */
export interface EpochInput {
  epoch: number;
  envelopes: EnvelopeInput[];
  /** The group's name sealed under the new key. Null for a DM or an unnamed group. */
  titleCiphertext: string | null;
}

export type SystemEvent =
  | { type: 'created' }
  | { type: 'renamed' }
  | { type: 'joined'; userIds: string[] }
  | { type: 'left' }
  | { type: 'removed'; userId: string }
  | { type: 'compare'; on: boolean }
  | { type: 'call'; callId: string; video: boolean; outcome: 'answered' | 'missed' | 'declined'; seconds: number };

export interface MessageReaction {
  /** `reactionId(...)`. */
  id: string;
  userId: string;
  epoch: number;
  ciphertext: string;
}

export interface SocialMessage {
  id: string;
  conversationId: string;
  /** Position in the conversation, from 1 with no gaps. */
  seq: number;
  rev: number;
  senderId: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  epoch: number;
  /** A sealed `MessageBody`. Null for a system message and once deleted. */
  ciphertext: string | null;
  /** Written by the server, so it is not encrypted. */
  system: SystemEvent | null;
  reactions: MessageReaction[];
}

/** One file inside an encrypted message. */
export interface MediaRef {
  id: string;
  kind: 'photo' | 'gif' | 'voice';
  /** The file's own key from `encryptMedia`. */
  key: string;
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
  /** A data URI of a few hundred bytes, drawn blurred until the file arrives. */
  blur?: string;
  seconds?: number;
  /** Loudness from 0 to 31, up to 48 bars. */
  waveform?: number[];
}

export interface ReplyRef {
  id: string;
  senderId: string;
  /** Up to 120 characters, or empty for media. */
  text: string;
  media?: MediaRef['kind'];
}

/** What `encryptMessage` seals. */
export interface MessageBody {
  v: 1;
  text: string;
  media?: MediaRef[];
  replyTo?: ReplyRef;
}

export interface MessagePage {
  messages: SocialMessage[];
  /** More exist in the direction asked for. */
  hasMore: boolean;
  /** The conversation's rev when the page was read. */
  rev: number;
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

/** The only progress data another person ever receives. Do not add fields. */
export interface DuelPlayer extends DuelLine {
  userId: string;
}

export interface Duel {
  range: DuelRange;
  startDateKey: string;
  endDateKey: string;
  /** The caller first. Only people who share a compare switch with the caller. All lines are equally long. */
  players: DuelPlayer[];
  /** Weeks of the last eight that began with Compare on for both and are over, from the caller's side. Only for one opponent. */
  record: { wins: number; losses: number; ties: number } | null;
}

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------

export interface CallParticipant {
  userId: string;
  deviceId: string;
}

export interface CallSummary {
  id: string;
  conversationId: string;
  startedBy: string;
  video: boolean;
  status: 'ringing' | 'active' | 'ended';
  startedAt: string;
  answeredAt: string | null;
  /** In the call now. */
  participants: CallParticipant[];
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

/** What `encryptCallSignal` seals between two participants. */
export type CallSignal = CallSignalStamp &
  (
    | { type: 'description'; description: { type: 'offer' | 'answer' | 'rollback' | 'pranswer'; sdp: string } }
    | { type: 'candidate'; candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } | null }
    | { type: 'media'; audio: boolean; video: boolean }
  );

/** Sealed with the signal, so the relay can neither repeat one nor hand it to another device. A call refuses one without. */
export interface CallSignalStamp {
  /** Rises with every signal of a device. */
  n?: number;
  toDeviceId?: string;
}

// ---------------------------------------------------------------------------
// Live socket
// ---------------------------------------------------------------------------

export interface LiveSession {
  /** `wss://…/connect?ticket=…`, usable once within a minute. */
  url: string;
  /** GET for ICE servers during the next hour. Answers only while this person is in a call. */
  iceUrl: string;
}

/**
 * Pushed to every connected device of a person. Each is also available over HTTP: a client that
 * reconnects refetches, so a missed event is never a lost message.
 */
export type LiveServerEvent =
  /** New or changed. Apply when its rev is higher than the one held. */
  | { t: 'message'; message: SocialMessage; rev: number }
  | { t: 'receipt'; conversationId: string; userId: string; deliveredSeq: number; seenSeq: number }
  /** Members, name, epoch, compare or mute changed, or the caller joined or left: refetch it. */
  | { t: 'conversation'; conversationId: string }
  /** Friends, requests or someone's profile changed: refetch. */
  | { t: 'people' }
  /** A new device asks for the account's key. */
  | { t: 'link' }
  /** Ringing, joined, left or ended. */
  | { t: 'call'; call: CallSummary }
  // Relayed from another person's socket, never stored.
  | { t: 'typing'; conversationId: string; userId: string; on: boolean }
  | { t: 'presence'; userId: string; online: boolean }
  | { t: 'signal'; conversationId: string; callId: string; epoch: number; fromUserId: string; fromDeviceId: string; data: string };

/** Sent by a client. `pass` is the conversation's signed pass from `GET /api/social/conversations/{id}/pass`. */
export type LiveClientEvent =
  | { t: 'typing'; pass: string; on: boolean }
  /** Ask for these conversations' members' presence, and to hear when it changes. */
  | { t: 'watch'; passes: string[] }
  /** False while nobody is at this device: it still hears everything, but no longer shows the person as online. */
  | { t: 'activity'; active: boolean }
  | { t: 'signal'; pass: string; callId: string; epoch: number; toUserId: string; toDeviceId: string; data: string };

/** Machine-readable `code` on a refused request. */
export type SocialErrorCode =
  /** The epoch moved: fetch the conversation and its keys, then retry. */
  | 'stale_epoch'
  /** Move the epoch first. */
  | 'needs_rotation'
  | 'username_taken'
  | 'no_profile'
  | 'not_friends'
  | 'call_full'
  /** The call is over, or this person is not in it any more. */
  | 'call_ended'
  /** This person is in the call on another of their devices. */
  | 'call_moved'
  | 'storage_full';
