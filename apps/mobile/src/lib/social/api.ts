/** Every `/api/social` route. docs/social.md is the contract; replies are unwrapped here, in one place. */
import type {
  CallSummary,
  Conversation,
  Duel,
  DuelRange,
  EpochInput,
  FriendsList,
  FriendState,
  KeyEnvelope,
  LiveSession,
  MessagePage,
  ReportReason,
  SocialMe,
  SocialMessage,
  SocialPerson,
} from '@progress-graph/core';

import { request } from '../api';
import type { RequestOptions } from '../api';

const id = (value: string) => encodeURIComponent(value);
const call = <T>(path: string, options?: RequestOptions) => request<T>(`/api/social${path}`, options);

export interface GifResult {
  id: string;
  previewUrl: string;
  url: string;
  width: number;
  height: number;
}

export interface MessageInput {
  id: string;
  epoch: number;
  ciphertext: string;
  mediaIds: string[];
}

export interface ReceiptInput {
  conversationId: string;
  deliveredSeq?: number;
  seenSeq?: number;
}

/** Edits, deletes and reactions answer with the changed message. */
type Changed = { message: SocialMessage };

export const socialApi = {
  me: () => call<SocialMe>('/me'),
  saveMe: (body: {
    username?: string;
    name?: string;
    bio?: string | null;
    avatarKey?: string | null;
    readReceipts?: boolean;
    showOnline?: boolean;
  }) => call<unknown>('/me', { method: 'PUT', body }),
  startAvatar: (body: { mime: string; sizeBytes: number }) =>
    call<{ key: string; uploadUrl: string }>('/me/avatar', { method: 'POST', body }),

  saveKey: (body: { publicKey: string; recovery: string; replacesVersion: number }) =>
    call<unknown>('/keys', { method: 'PUT', body }),
  recovery: () => call<{ recovery: string | null; publicKey: string; version: number }>('/keys/recovery'),

  startLink: (publicKey: string) => call<{ id: string }>('/links', { method: 'POST', body: { publicKey, name: 'Phone' } }),
  links: async () =>
    (await call<{ links: Array<{ id: string; publicKey: string; createdAt: string; name?: string | null; expiresAt?: string }> }>('/links')).links,
  link: (linkId: string) => call<{ box: string | null }>(`/links/${id(linkId)}`),
  approveLink: (linkId: string, box: string) => call<unknown>(`/links/${id(linkId)}`, { method: 'PUT', body: { box } }),
  removeLink: (linkId: string) => call<unknown>(`/links/${id(linkId)}`, { method: 'DELETE' }),

  person: (username: string) => call<{ person: SocialPerson; state: FriendState }>('/people', { query: { username } }),
  friends: () => call<FriendsList>('/friends'),
  requestFriend: (userId: string) => call<unknown>('/friends', { method: 'POST', body: { userId } }),
  acceptFriend: (userId: string) => call<unknown>(`/friends/${id(userId)}`, { method: 'PUT', body: {} }),
  removeFriend: (userId: string) => call<unknown>(`/friends/${id(userId)}`, { method: 'DELETE' }),
  blocks: async () => (await call<{ blocked: SocialPerson[] }>('/blocks')).blocked,
  block: (userId: string) => call<unknown>(`/blocks/${id(userId)}`, { method: 'PUT', body: {} }),
  unblock: (userId: string) => call<unknown>(`/blocks/${id(userId)}`, { method: 'DELETE' }),
  report: (body: { userId: string; reason: ReportReason; note?: string }) =>
    call<unknown>('/reports', { method: 'POST', body }),

  /** Newest first. A server without pages answers with everything and no `hasMore`. */
  conversations: (before?: string) =>
    call<{ conversations: Conversation[]; hasMore?: boolean; next?: string | null }>('/conversations', { query: { before } }),
  conversation: async (conversationId: string) =>
    (await call<{ conversation: Conversation }>(`/conversations/${id(conversationId)}`)).conversation,
  createConversation: async (body: { id: string; kind: 'dm' | 'group'; memberIds: string[]; keys: EpochInput }) =>
    (await call<{ conversation: Conversation }>('/conversations', { method: 'POST', body })).conversation,
  updateConversation: (
    conversationId: string,
    body: { muted?: boolean; compare?: boolean; title?: { epoch: number; ciphertext: string | null } },
  ) => call<unknown>(`/conversations/${id(conversationId)}`, { method: 'PATCH', body }),
  leaveConversation: (conversationId: string) => call<unknown>(`/conversations/${id(conversationId)}`, { method: 'DELETE' }),
  /** The newest epochs below `before`. */
  keys: (conversationId: string, before?: number) =>
    call<{ keys: KeyEnvelope[]; hasMore?: boolean }>(`/conversations/${id(conversationId)}/keys`, {
      query: { before: before === undefined ? undefined : String(before) },
    }),
  moveEpoch: (conversationId: string, body: EpochInput) =>
    call<unknown>(`/conversations/${id(conversationId)}/keys`, { method: 'POST', body }),
  pass: (conversationId: string) =>
    call<{ pass: string; expiresAt: string | number }>(`/conversations/${id(conversationId)}/pass`),
  addMembers: (conversationId: string, body: { userIds: string[]; keys: EpochInput }) =>
    call<unknown>(`/conversations/${id(conversationId)}/members`, { method: 'POST', body }),
  setRole: (conversationId: string, userId: string, role: 'admin' | 'member') =>
    call<unknown>(`/conversations/${id(conversationId)}/members/${id(userId)}`, { method: 'PUT', body: { role } }),
  removeMember: (conversationId: string, userId: string, keys: EpochInput) =>
    call<unknown>(`/conversations/${id(conversationId)}/members/${id(userId)}`, { method: 'DELETE', body: { keys } }),

  messages: (conversationId: string, page: { before?: number; sinceRev?: number; limit?: number }) =>
    call<MessagePage>(`/conversations/${id(conversationId)}/messages`, {
      query: {
        before: page.before === undefined ? undefined : String(page.before),
        sinceRev: page.sinceRev === undefined ? undefined : String(page.sinceRev),
        limit: page.limit === undefined ? undefined : String(page.limit),
      },
    }),
  sendMessage: async (conversationId: string, body: MessageInput) =>
    (await call<{ message: SocialMessage }>(`/conversations/${id(conversationId)}/messages`, { method: 'POST', body })).message,
  editMessage: (messageId: string, body: { epoch: number; ciphertext: string }) =>
    call<Changed>(`/messages/${id(messageId)}`, { method: 'PATCH', body }),
  removeMessage: (messageId: string) => call<Changed>(`/messages/${id(messageId)}`, { method: 'DELETE' }),
  addReaction: (messageId: string, reactionId: string, body: { epoch: number; ciphertext: string }) =>
    call<Changed>(`/messages/${id(messageId)}/reactions/${id(reactionId)}`, { method: 'PUT', body }),
  removeReaction: (messageId: string, reactionId: string) =>
    call<Changed>(`/messages/${id(messageId)}/reactions/${id(reactionId)}`, { method: 'DELETE' }),
  receipts: (receipts: ReceiptInput[]) => call<unknown>('/receipts', { method: 'POST', body: { receipts } }),

  startMedia: (body: { conversationId: string; sizeBytes: number }) =>
    call<{ id: string; uploadUrl: string }>('/media', { method: 'POST', body }),
  media: (mediaId: string) => call<{ url: string; expiresAt: string | number }>(`/media/${id(mediaId)}`),

  compare: (range: DuelRange, dateKey: string, conversationId?: string) =>
    call<Duel>(conversationId ? `/conversations/${id(conversationId)}/compare` : '/compare', { query: { range, dateKey } }),

  startCall: async (body: { id: string; conversationId: string; deviceId: string; video: boolean }) =>
    (await call<{ call: CallSummary }>('/calls', { method: 'POST', body })).call,
  callStep: async (callId: string, step: 'join' | 'leave' | 'decline', deviceId: string) =>
    (await call<{ call: CallSummary }>(`/calls/${id(callId)}/${step}`, { method: 'POST', body: { deviceId } })).call,
  /** Says this device is still in the call. Refused with `call_moved` or `call_ended` when it is not. */
  callHere: (callId: string, deviceId: string) =>
    call<unknown>(`/calls/${id(callId)}/here`, { method: 'POST', body: { deviceId } }),

  live: (deviceId: string) => call<LiveSession>('/live', { method: 'POST', body: { deviceId } }),
  savePush: (body: { token: string; platform: 'android' | 'ios'; deviceId: string }) =>
    call<unknown>('/push', { method: 'PUT', body }),
  removePush: (deviceId: string) => call<unknown>('/push', { method: 'DELETE', body: { deviceId }, timeoutMs: 4_000 }),
  gifs: async (q: string) => (await call<{ gifs: GifResult[] }>('/gifs', { query: { q } })).gifs,
  /** The file behind a page or short link of a GIF. The service does not let every client ask it. */
  gifPage: async (url: string) => (await call<{ url: string | null }>('/gifs/page', { query: { url } })).url,
  /** How large a GIF on any other site is. Null when it is none or cannot be read from here. */
  gifSize: async (url: string): Promise<number | null> => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 5_000);
    try {
      const { ok, headers } = await fetch(url, { method: 'HEAD', credentials: 'omit', signal: abort.signal });
      return ok && /^image\/gif\b/i.test(headers.get('Content-Type') ?? '') ? Number(headers.get('Content-Length')) || null : null;
    } finally {
      clearTimeout(timer);
    }
  },
};

export type SocialApi = typeof socialApi;
