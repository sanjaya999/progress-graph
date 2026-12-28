/**
 * One account's messages: sync, decryption, sending, receipts and the live socket. It knows nothing
 * of React Native, so tests run it against a fake server; `session.ts` gives it the device.
 *
 * The server is the source of truth. The phone holds its ciphertext, decrypts only what a screen
 * shows, and catches up by `rev`, so nothing that happened while it was away is missed.
 */
import {
  callSignalSchema,
  createId,
  createIdentity,
  createLinkKey,
  createRecoveryCode,
  decryptCallSignal,
  decryptMessage,
  decryptReaction,
  encryptCallSignal,
  encryptMessage,
  encryptReaction,
  encryptTitle,
  gifElsewhere,
  gifLink,
  gifPage,
  identityFromSeed,
  linkCheckCode,
  MEDIA_LIMITS,
  messageBodySchema,
  normalizeRecoveryCode,
  openLinkSeed,
  openRecoverySeed,
  reactionId,
  safetyCode,
  sealSeedForLink,
  sealDeviceSeed,
  sealSeedForRecovery,
  SOCIAL_LIMITS,
} from '@progress-graph/core';
import type {
  CallSignal,
  CallSummary,
  Conversation,
  FriendsList,
  Identity,
  LiveServerEvent,
  MediaRef,
  MessageBody,
  RandomBytes,
  ReplyRef,
  SocialMe,
  SocialMessage,
  SocialPerson,
} from '@progress-graph/core';

import type { SocialApi } from './api';
import type { Attachment, Chat, ChatMedia, ChatMember, ChatMessage, Quoted, SocialActions, SocialCallBridge, SocialStatus, ThreadState } from './contract';
import { createEmitter, createLru } from './emitter';
import { epochConflict, withEpoch } from './epochs';
import type { EpochSource } from './epochs';
import { createKeyring, createSealer } from './keyring';
import { isDrawableBlur, isOwnedBy } from './mediaPlan';
import type { CachedFile, FileOwner } from './mediaPlan';
import { withCleanNames } from './names';
import { buildNotice, noticeMessages } from './notice';
import type { MessageNotice } from './notice';
import { createMessageOutbox } from './outbox';
import type { OutgoingItem } from './outbox';
import { createReceipts } from './receipts';
import { createLiveSocket } from './socket';
import type { SocketLike } from './socket';
import type { MetaKey, SocialStore, StoredConversation } from './store';
import {
  applyChanges,
  applyLatest,
  applyLive,
  applyOlder,
  countUnread,
  EMPTY_WINDOW,
  isNewer,
  mergeConversation,
  myPosition,
  planPull,
  withMessage,
  withReceipt,
} from './sync';
import { createTypingList, createTypingSender } from './typing';
import { bodyLine, chatTitle, groupReactions, previewLine, readersBySeq, sendState, shownContent, systemLine, unknownPerson } from './view';

/** A file compressed, encrypted and ready to upload. */
export interface PreparedMedia {
  /** The sealed file. */
  file: string;
  sealedBytes: number;
  /** The same picture or recording before encryption, for this phone's own cache. */
  plain: string;
  ref: Omit<MediaRef, 'id'>;
}

export type MediaOwner = Pick<CachedFile, 'chat' | 'message'>;

/** Files on the phone. `media.ts` is the real one. */
export interface MediaPort {
  /** Rejects with the reason when a file can never be sent. */
  check(attachment: Attachment): Promise<void>;
  /** Copies a picked file to where the system does not clear it. An address stays as it is. */
  hold(attachment: Attachment, name: string): Promise<Attachment>;
  prepare(attachment: Attachment, name: string): Promise<PreparedMedia>;
  /** The readable copy of an unsent file, from its sealed one when it is gone. */
  reopen(prepared: PreparedMedia): Promise<string>;
  /** Deletes unsent files that belong to none of `names`. */
  tidy(names: string[]): Promise<void>;
  exists(file: string): Promise<boolean>;
  upload(url: string, file: string, mime: string): Promise<void>;
  avatar(picture: Attachment): Promise<{ file: string; mime: string; bytes: number }>;
  /** Copies a sent file into the cache under its media id. */
  adopt(mediaId: string, prepared: PreparedMedia, owner: MediaOwner): Promise<string>;
  /** The decrypted file, from the cache or from `address`. */
  open(media: MediaRef, owner: MediaOwner, address: () => Promise<string>): Promise<string>;
  /** Deletes the decrypted files of a message or a chat. Returns their media ids. */
  forget(owner: FileOwner): Promise<string[]>;
  /** Deletes the app's own files among `files`; anything else, such as the gallery's, stays. */
  discard(files: string[]): Promise<void>;
}

export interface EngineDeps {
  userId: string;
  api: SocialApi;
  store: SocialStore;
  storeKey: Uint8Array;
  /** The identity seed's home, outside the store. */
  seed: { read(): Promise<Uint8Array | null>; write(seed: Uint8Array): Promise<void>; clear(): Promise<void> };
  /** A recovery code nobody has said they saved yet. As secret as the seed. */
  code: { read(): Promise<string | null>; write(code: string): Promise<void>; clear(): Promise<void> };
  deviceId(): Promise<string>;
  media: MediaPort;
  random: RandomBytes;
  now(): number;
  /** Runs `task` after `delayMs`. Returns a cancel function. */
  schedule(delayMs: number, task: () => void): () => void;
  /** Lets the screen draw between slices of work. */
  yieldNow(): Promise<void>;
  openSocket(url: string): SocketLike;
  getJson(url: string): Promise<unknown>;
  notify(notice: MessageNotice): Promise<void>;
  clearNotice(conversationId: string): void;
  /** Today's date key, for Compare. */
  today(): string;
}

/** The part of the bridge that needs an account. */
export type EngineCallBridge = Omit<SocialCallBridge, 'setPushHandler'>;

interface OutgoingMedia {
  attachment: Attachment;
  prepared?: PreparedMedia;
  uploaded?: { id: string; at: number };
}

export interface OutgoingBody {
  text: string;
  replyTo?: ReplyRef;
  media: OutgoingMedia[];
}

interface Thread {
  id: string;
  users: number;
  /** Newest first, without gaps, from the newest held down to where the person scrolled. */
  rows: SocialMessage[];
  /** The store has nothing below `rows`. */
  storeEnd: boolean;
  ready: boolean;
  loadingMore: boolean;
  views: Map<string, { sig: string; view: ChatMessage }>;
  state: ThreadState;
  building: Promise<void> | null;
  dirty: boolean;
}

export interface PendingLink {
  name?: string | null;
  expiresAt?: string;
  id: string;
  checkCode: string;
  createdAt: string;
}

const LATEST_PAGE = 40;
const THREAD_PAGE = 30;
const HISTORY_PAGE = 50;
/** JS work between two frames. */
const SLICE_MS = 8;
/** Chats fetched in full on a new phone; older ones load when opened. */
const FIRST_SYNC_CHATS = 30;
const PULLS_AT_ONCE = 3;
/** A server drops files it never saw sent after an hour. */
const UPLOAD_VALID_MS = 45 * 60_000;
/** Chats whose members' presence is followed. Each needs a signed pass. */
const WATCHED_CHATS = 15;
const REWATCH_MS = 50 * 60_000;
/** While the socket cannot connect, the list is read this often instead. */
const POLL_MS = 30_000;
const LINK_POLL_MS = 3_000;
/** Unread messages counted one by one; beyond that the server's number stands. */
const RECOUNT_MAX = 200;
const LINK_VALID_MS = 10 * 60_000;
const RECHECK_ME_MS = 10 * 60_000;
/** How long a server lets a call ring. */
const RING_MS = 60_000;
const SAVE_DRAFTS_MS = 500;
const QUOTE_LENGTH = 120;

const NO_PEOPLE: FriendsList = { friends: [], incoming: [], outgoing: [] };

const statusOf = (error: unknown): number | null => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');

/** Milliseconds from an ISO date, or from Unix seconds or milliseconds. */
const instant = (value: string | number) => (typeof value === 'string' ? Date.parse(value) : value < 1e12 ? value * 1000 : value);

export function createEngine(deps: EngineDeps) {
  const { userId, store, media, random, now, schedule, yieldNow } = deps;
  const api = withCleanNames(deps.api);
  const emitter = createEmitter();
  const sealer = createSealer(deps.storeKey, random);

  let alive = true;
  let identity: Identity | null = null;
  let me: SocialMe | null = null;
  let status: SocialStatus = { state: 'loading' };
  let foreground = false;
  /** Whether the phone's own data was read; before that the key only looks missing. */
  let isLoaded = false;
  let activeChat: string | null = null;

  const rows = new Map<string, StoredConversation>();
  let chats: Chat[] = [];
  let chatsLoading = true;
  let chatsError: string | null = null;
  let people: FriendsList = NO_PEOPLE;
  let peopleLoading = true;
  const online = new Set<string>();
  const threads = new Map<string, Thread>();
  /** Decrypted text by message and rev. Bounded: a long scroll must not fill the memory. */
  const bodies = createLru<{ body: MessageBody | null }>(400);
  const emojis = createLru<string>(400);
  const pendingReactions = new Map<string, Map<string, boolean>>();
  /** Files this phone already has, by media id. */
  const localFiles = new Map<string, string>();
  /** The message each file on a screen belongs to, by media id. */
  const mediaOwners = new Map<string, MediaOwner>();

  async function forgetFiles(owner: FileOwner): Promise<void> {
    for (const [id, held] of mediaOwners) if (isOwnedBy(held, owner)) mediaOwners.delete(id);
    for (const id of await media.forget(owner)) localFiles.delete(id);
  }

  /** Before messages are stored: files and notifications of deleted ones go, and replies to them are drawn again. */
  function takeIn(messages: readonly SocialMessage[]) {
    for (const { id, conversationId, seq, senderId, deletedAt } of messages) {
      threads.get(conversationId)?.views.forEach(({ view }, viewId, views) => {
        if (view.replyTo?.id === id) views.delete(viewId);
      });
      if (!deletedAt) continue;
      keep(forgetFiles({ message: id }));
      const row = rows.get(conversationId);
      if (row && senderId !== userId && seq <= row.notifiedSeq && seq > seenSeqOf(row.conversation)) deps.clearNotice(conversationId);
    }
  }

  const seenSeqOf = (conversation: Conversation) => conversation.members.find((member) => member.person.id === userId)?.seenSeq ?? 0;

  const keyring = createKeyring({ userId, api, store, sealer, random, identity: () => identity, isMember, now, yieldNow });

  function isMember(conversationId: string, personId: string): boolean {
    return !!rows.get(conversationId)?.conversation.members.some((member) => member.person.id === personId);
  }

  /**
   * Why nothing goes out in a direct chat, or null. Only the two people it began with may read it,
   * whoever else the server lists.
   */
  function closedReason({ conversation, partner }: StoredConversation): string | null {
    if (conversation.kind !== 'dm') return null;
    const others = conversation.members.filter((member) => member.person.id !== userId);
    if (!others.length) return 'They left this chat';
    return others.length > 1 || others[0].person.id !== partner ? 'Someone else is in this chat, so nothing is sent' : null;
  }

  /** The chat, if messages may go out in it. */
  function openRow(conversationId: string): StoredConversation {
    const row = rowOf(conversationId);
    const reason = closedReason(row);
    if (reason) throw new Error(`${reason}.`);
    return row;
  }

  const isReady = () => alive && status.state === 'ready';

  function requireReady(): { identity: Identity } {
    if (!isReady() || !identity) throw new Error('Messages aren’t set up on this phone.');
    return { identity };
  }

  function rowOf(conversationId: string): StoredConversation {
    const row = rows.get(conversationId);
    if (!row) throw new Error('This chat is no longer available.');
    return row;
  }

  const emit = (topic: string) => {
    if (alive) emitter.emit(topic);
  };

  /** Writes that only save time later: a failure costs a refetch, never a message. */
  const keep = (write: Promise<unknown>) => void write.catch(() => {});

  const setMeta = (key: MetaKey, value: unknown) => keep(store.setMeta(key, JSON.stringify(value)));

  // -------------------------------------------------------------------------
  // Decryption
  // -------------------------------------------------------------------------

  /** Newest epochs whose maker was already looked up again. */
  const rechecks = new Map<string, Promise<void>>();

  /**
   * Reads the conversation once more before a new epoch's key is doubted: someone who just started
   * over may write before this phone has heard of their new key.
   */
  function recheck(conversationId: string, epoch: number): Promise<void> {
    const row = rows.get(conversationId);
    if (row && epoch < row.conversation.epoch) return Promise.resolve();
    const place = `${conversationId}:${epoch}`;
    const held = rechecks.get(place);
    if (held) return held;
    keyring.expectNew(conversationId);
    const run = refreshConversation(conversationId).catch(() => void rechecks.delete(place));
    rechecks.set(place, run);
    return run;
  }

  /** Messages whose key could not be asked for yet, as without a connection. */
  const waitingForKey = new Set<string>();

  interface Opened {
    /** Null when it cannot be read: no key on this phone, or a broken client sent it. */
    body: MessageBody | null;
    /** Whether the key came from someone who may make one. Otherwise the server could have written this. */
    trusted: boolean;
  }

  async function read(message: SocialMessage): Promise<Opened> {
    if (!message.ciphertext) return { body: null, trusted: true };
    const held = await keyring.key(message.conversationId, message.epoch);
    if (held || keyring.isMissing(message.conversationId, message.epoch)) waitingForKey.delete(message.id);
    else waitingForKey.add(message.id);
    // Not remembered: the key may arrive later.
    if (!held) return { body: null, trusted: true };
    const { key, trusted } = held;
    if (!trusted) void recheck(message.conversationId, message.epoch);
    const cacheKey = `${message.id}:${message.rev}`;
    const cached = bodies.get(cacheKey);
    if (cached) return { ...cached, trusted };
    let body: MessageBody | null = null;
    try {
      const parsed = messageBodySchema.safeParse(
        decryptMessage(key, message.ciphertext, {
          conversationId: message.conversationId,
          epoch: message.epoch,
          senderId: message.senderId,
          messageId: message.id,
        }),
      );
      if (parsed.success) body = parsed.data;
    } catch {
      // Not authentic; shown as unreadable.
    }
    bodies.set(cacheKey, { body });
    return { body, trusted };
  }

  async function readReactions(message: SocialMessage): Promise<Array<{ id: string; emoji: string; userId: string }>> {
    const out: Array<{ id: string; emoji: string; userId: string }> = [];
    for (const reaction of message.reactions) {
      const held = await keyring.key(message.conversationId, reaction.epoch);
      // One the server could have made is left out.
      if (!held?.trusted) continue;
      let emoji = emojis.get(reaction.id);
      if (emoji === undefined) {
        try {
          emoji = decryptReaction(held.key, reaction.ciphertext, { messageId: message.id, userId: reaction.userId });
        } catch {
          continue;
        }
        emojis.set(reaction.id, emoji);
      }
      out.push({ id: reaction.id, emoji, userId: reaction.userId });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // What the screens see
  // -------------------------------------------------------------------------

  const typing = createTypingList({ schedule, onChange: () => publishChats() });

  const personOf = (id: string): SocialPerson =>
    id === userId && me?.profile ? me.profile : (keyring.person(id) ?? unknownPerson(id));

  const nameOf = (id: string) => (id === userId ? 'You' : personOf(id).name);

  function memberView(member: Conversation['members'][number], conversationId: string): ChatMember {
    const isMe = member.person.id === userId;
    return {
      person: member.person,
      role: member.role,
      deliveredSeq: member.deliveredSeq,
      seenSeq: member.seenSeq,
      compare: member.compare,
      online: !isMe && online.has(member.person.id),
      typing: !isMe && typing.has(conversationId, member.person.id),
      keyChanged: !isMe && keyring.keyChanged(member.person),
    };
  }

  const othersOf = (conversation: Conversation) =>
    conversation.members.filter((member) => member.person.id !== userId).map((member) => memberView(member, conversation.id));

  async function chatView(row: StoredConversation): Promise<Chat | null> {
    const { conversation } = row;
    const mine = conversation.members.find((member) => member.person.id === userId);
    if (!mine) return null;
    const unsent = outbox.list(conversation.id).at(-1);
    const last = conversation.lastMessage;
    const preview = unsent
      ? `You: ${bodyLine({ text: unsent.body.text, media: unsent.body.media.map((item) => item.attachment) })}`
      : previewLine({ message: last, ...(last ? await read(last) : { body: null, trusted: true }), kind: conversation.kind, userId, nameOf });
    return {
      id: conversation.id,
      kind: conversation.kind,
      title: chatTitle(conversation, conversation.kind === 'group' ? await keyring.title(conversation) : null, userId),
      others: othersOf(conversation),
      me: memberView(mine, conversation.id),
      preview,
      lastAt: unsent?.createdAt ?? last?.createdAt ?? conversation.updatedAt,
      unread: conversation.unread,
      muted: conversation.muted,
      closed: closedReason(row),
      call: conversation.call && conversation.call.status !== 'ended' ? conversation.call : null,
    };
  }

  let building: Promise<void> | null = null;
  let chatsDirty = false;
  const chatSigs = new Map<string, { sig: string; chat: Chat }>();

  async function buildChats(): Promise<void> {
    do {
      chatsDirty = false;
      const next: Chat[] = [];
      let started = now();
      for (const row of [...rows.values()]) {
        // One chat that cannot be drawn must not take the others with it.
        const chat = await chatView(row).catch(() => chatSigs.get(row.conversation.id)?.chat ?? null);
        if (!alive) return;
        if (chat) {
          // The same object while nothing changed, so a memoized row does not render again.
          const sig = JSON.stringify(chat);
          const known = chatSigs.get(chat.id);
          if (known?.sig === sig) next.push(known.chat);
          else {
            chatSigs.set(chat.id, { sig, chat });
            next.push(chat);
          }
        }
        if (now() - started > SLICE_MS) {
          await yieldNow();
          started = now();
        }
      }
      chats = next.sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
      emit('chats');
    } while (chatsDirty && alive);
  }

  /** Rebuilds the list soon. Calls while it is being built fold into one more pass. */
  function publishChats(): Promise<void> {
    if (building) {
      chatsDirty = true;
      return building;
    }
    building = buildChats().finally(() => {
      building = null;
    });
    return building;
  }

  function setRow(row: StoredConversation) {
    const before = rows.get(row.conversation.id)?.conversation.unread ?? 0;
    rows.set(row.conversation.id, row);
    // Read here or on another device: the notification is stale.
    if (before > 0 && row.conversation.unread === 0) deps.clearNotice(row.conversation.id);
    keep(store.putConversation(row));
    void publishChats();
  }

  function setStatus(next: SocialStatus) {
    if (JSON.stringify(next) === JSON.stringify(status)) return;
    status = next;
    emit('status');
  }

  // -------------------------------------------------------------------------
  // Threads
  // -------------------------------------------------------------------------

  const EMPTY_THREAD: ThreadState = { messages: [], loading: true, hasMore: false, loadMore: () => {} };

  /** What an unsent picture's view is about. */
  function outgoingMedia(viewId: string): OutgoingMedia | undefined {
    const [itemId, index] = viewId.split(':');
    return outbox.get(itemId)?.body.media[Number(index)];
  }

  function outgoingView(item: OutgoingItem<OutgoingBody>): ChatMessage {
    const mediaViews: ChatMedia[] = item.body.media.map(({ attachment, prepared }, index) => ({
      key: '',
      bytes: 0,
      mime: attachment.mime,
      width: attachment.width,
      height: attachment.height,
      seconds: attachment.seconds,
      waveform: attachment.waveform,
      ...prepared?.ref,
      kind: attachment.kind,
      id: `${item.id}:${index}`,
      localUri: prepared?.plain ?? attachment.uri,
    }));
    return {
      id: item.id,
      seq: null,
      sender: personOf(userId),
      mine: true,
      createdAt: item.createdAt,
      edited: false,
      deleted: false,
      locked: false,
      ...shownContent(item.id, item.body.text, mediaViews),
      replyTo: item.body.replyTo ?? null,
      reactions: [],
      state: item.state === 'failed' ? 'failed' : 'sending',
      seenBy: [],
      system: null,
      ...(item.error ? { error: item.error } : {}),
    };
  }

  /** The words of an answered message, from the message itself when this phone has it. */
  async function quoted(message: SocialMessage, reply: ReplyRef): Promise<Quoted> {
    const claim: Quoted = message.senderId === userId ? reply : { ...reply, claimed: true };
    const original = threads.get(message.conversationId)?.rows.find((row) => row.id === reply.id) ?? (await store.message(reply.id).catch(() => null));
    if (!original || original.conversationId !== message.conversationId) return claim;
    const { id, senderId } = original;
    if (original.deletedAt) return { id, senderId, text: 'Deleted message' };
    const { body, trusted } = await read(original);
    if (!body || !trusted) return claim;
    if (!body.media?.length && gifLink(body.text)) return { id, senderId, text: '', media: 'gif' };
    const media = body.media?.[0]?.kind;
    return { id, senderId, text: body.text.slice(0, QUOTE_LENGTH), ...(!body.text && media ? { media } : {}) };
  }

  /** Stands in for a message this version cannot draw. */
  const unreadableView = (message: SocialMessage): ChatMessage => ({
    id: message.id,
    seq: message.seq,
    sender: personOf(message.senderId),
    mine: message.senderId === userId,
    createdAt: message.createdAt,
    edited: false,
    deleted: false,
    locked: true,
    text: '',
    media: [],
    replyTo: null,
    reactions: [],
    state: null,
    seenBy: [],
    system: null,
  });

  async function messageView(message: SocialMessage, others: ChatMember[], seenBy: SocialPerson[]): Promise<ChatMessage> {
    const { body, trusted } = await read(message);
    const mine = message.senderId === userId;
    const deleted = message.deletedAt !== null;
    return {
      id: message.id,
      seq: message.seq,
      sender: personOf(message.senderId),
      mine,
      createdAt: message.createdAt,
      edited: message.editedAt !== null,
      deleted,
      locked: !deleted && !message.system && !body,
      ...(message.system
        ? { text: systemLine(message.system, message.senderId, userId, nameOf), media: [] }
        : deleted
          ? { text: '', media: [] }
          : shownContent(
              message.id,
              body?.text ?? '',
              (body?.media ?? []).map(({ blur, ...item }) => {
                mediaOwners.set(item.id, { chat: message.conversationId, message: message.id });
                const localUri = localFiles.get(item.id);
                return { ...item, ...(blur && isDrawableBlur(blur) ? { blur } : {}), ...(localUri ? { localUri } : {}) };
              }),
            )),
      replyTo: body?.replyTo ? await quoted(message, body.replyTo) : null,
      reactions: groupReactions(await readReactions(message), userId, pendingReactions.get(message.id)),
      state: mine && !message.system ? sendState(message.seq, others) : null,
      seenBy,
      system: message.system,
      ...(body && !trusted ? { unverified: true } : {}),
    };
  }

  async function buildThread(thread: Thread): Promise<void> {
    do {
      thread.dirty = false;
      const row = rows.get(thread.id);
      const others = row ? othersOf(row.conversation) : [];
      // A key accepted or a member gone can change whose messages are believed.
      const circle = `${keyring.version()} ${others.map((member) => member.person.id).join()}`;
      const readers = row?.conversation.kind === 'group' ? readersBySeq(thread.rows, others) : null;
      const held = new Set(thread.rows.map((message) => message.id));
      const outgoing = outbox
        .list(thread.id)
        .filter((item) => !held.has(item.id))
        .reverse()
        .map((item) => {
          const sig = `${item.state}:${item.error}:${item.body.media.map((entry) => Boolean(entry.prepared)).join()}`;
          return cached(thread, item.id, sig, () => outgoingView(item));
        });
      const messages: ChatMessage[] = [];
      let started = now();
      const show = () => {
        const window = row?.window ?? EMPTY_WINDOW;
        thread.state = {
          messages: [...outgoing, ...messages],
          loading: !thread.ready || thread.loadingMore,
          hasMore: thread.rows.length > 0 && (!thread.storeEnd || window.oldestSeq > 0),
          loadMore: thread.state.loadMore,
        };
        emit(`thread:${thread.id}`);
      };
      const first = thread.state.messages.length === 0;
      for (const message of thread.rows) {
        const seenBy = readers?.get(message.seq) ?? [];
        const sig = [
          message.rev,
          circle,
          message.senderId === userId ? sendState(message.seq, others) : '',
          seenBy.map((person) => person.id).join(),
          personOf(message.senderId).name,
          personOf(message.senderId).avatarUrl,
          [...(pendingReactions.get(message.id) ?? [])].join(),
        ].join('|');
        const known = thread.views.get(message.id);
        if (known && known.sig === sig && !known.view.locked) messages.push(known.view);
        else {
          const view = await messageView(message, others, seenBy).catch(() => unreadableView(message));
          if (!alive) return;
          thread.views.set(message.id, { sig, view });
          messages.push(view);
        }
        // The newest messages fill the screen; show them before the ones above it.
        const screenful = first && messages.length === 12;
        if (screenful) show();
        if (screenful || now() - started > SLICE_MS) {
          await yieldNow();
          started = now();
        }
      }
      show();
    } while (thread.dirty && alive);
    if (thread.id === activeChat) markSeen();
  }

  function cached(thread: Thread, id: string, sig: string, make: () => ChatMessage): ChatMessage {
    const known = thread.views.get(id);
    if (known?.sig === sig) return known.view;
    const view = make();
    thread.views.set(id, { sig, view });
    return view;
  }

  function publishThread(conversationId: string): Promise<void> {
    const thread = threads.get(conversationId);
    if (!thread) return Promise.resolve();
    if (thread.building) {
      thread.dirty = true;
      return thread.building;
    }
    thread.building = buildThread(thread).finally(() => {
      thread.building = null;
    });
    return thread.building;
  }

  const publishThreads = () => threads.forEach((thread) => void publishThread(thread.id));

  /** Puts changed messages into an open thread without reading the store again. */
  function patchThread(conversationId: string, messages: readonly SocialMessage[]) {
    const thread = threads.get(conversationId);
    if (!thread?.ready) return;
    const lowest = thread.rows.at(-1)?.seq ?? 0;
    const byId = new Map(thread.rows.map((message) => [message.id, message]));
    for (const message of messages) {
      if (message.seq < lowest && !thread.storeEnd) continue;
      if (isNewer(message, byId.get(message.id))) byId.set(message.id, message);
    }
    thread.rows = [...byId.values()].sort((a, b) => b.seq - a.seq);
    void publishThread(conversationId);
  }

  async function loadThread(thread: Thread): Promise<void> {
    let page = await store.messages(thread.id, null, THREAD_PAGE).catch(() => []);
    const newest = rows.get(thread.id);
    // A message that arrived during the read was not patched in, so read it too.
    if (newest && newest.window.syncedRev !== null && newest.conversation.lastSeq > (page[0]?.seq ?? 0)) {
      page = await store.messages(thread.id, null, THREAD_PAGE).catch(() => page);
    }
    if (!alive || threads.get(thread.id) !== thread) return;
    thread.rows = page;
    thread.storeEnd = page.length < THREAD_PAGE;
    const window = rows.get(thread.id)?.window;
    // With nothing held yet, the first page decides whether the chat is empty.
    thread.ready = page.length > 0 || (window !== undefined && window.syncedRev !== null);
    await publishThread(thread.id);
  }

  async function loadMore(conversationId: string): Promise<void> {
    const thread = threads.get(conversationId);
    if (!thread?.ready || thread.loadingMore || !thread.state.hasMore) return;
    thread.loadingMore = true;
    void publishThread(conversationId);
    try {
      const below = () => thread.rows.at(-1)?.seq ?? null;
      let page = await store.messages(conversationId, below(), THREAD_PAGE);
      const row = rows.get(conversationId);
      if (page.length < THREAD_PAGE && row && row.window.oldestSeq > 0) {
        const older = await api.messages(conversationId, { before: row.window.oldestSeq, limit: HISTORY_PAGE });
        await store.putMessages(conversationId, older.messages);
        takeIn(older.messages);
        const current = rows.get(conversationId);
        if (!alive || !current) return;
        setRow({ ...current, window: applyOlder(current.window, older).window });
        page = await store.messages(conversationId, below(), THREAD_PAGE);
      }
      const held = new Set(thread.rows.map((message) => message.id));
      thread.rows = [...thread.rows, ...page.filter((message) => !held.has(message.id))];
      thread.storeEnd = page.length < THREAD_PAGE;
    } catch {
      // Without a connection the list stops here; scrolling up asks again.
    } finally {
      thread.loadingMore = false;
      void publishThread(conversationId);
    }
  }

  /** Keeps a thread ready while a screen shows it. */
  function openThread(conversationId: string): () => void {
    let thread = threads.get(conversationId);
    if (!thread) {
      thread = {
        id: conversationId,
        users: 0,
        rows: [],
        storeEnd: false,
        ready: false,
        loadingMore: false,
        views: new Map(),
        state: { ...EMPTY_THREAD, loadMore: () => void loadMore(conversationId) },
        building: null,
        dirty: false,
      };
      threads.set(conversationId, thread);
      void loadThread(thread);
      if (isReady()) keep(pull(conversationId));
    }
    thread.users++;
    const opened = thread;
    return () => {
      if (--opened.users === 0 && threads.get(conversationId) === opened) threads.delete(conversationId);
    };
  }

  // -------------------------------------------------------------------------
  // Unsent text
  // -------------------------------------------------------------------------

  let drafts: Record<string, string> = {};
  let cancelDrafts: (() => void) | null = null;

  function saveDrafts() {
    if (!cancelDrafts) return;
    cancelDrafts();
    cancelDrafts = null;
    setMeta('drafts', drafts);
  }

  function setDraft(conversationId: string, text: string) {
    if ((drafts[conversationId] ?? '') === text) return;
    drafts = { ...drafts, [conversationId]: text };
    if (!text) delete drafts[conversationId];
    cancelDrafts?.();
    cancelDrafts = schedule(SAVE_DRAFTS_MS, saveDrafts);
  }

  // -------------------------------------------------------------------------
  // Receipts and the open chat
  // -------------------------------------------------------------------------

  const receipts = createReceipts({ send: (list) => api.receipts(list), schedule });

  /** Whether the end of the open chat is on screen, and not scrolled out of it. */
  let isAtNewest = true;

  /** The newest message on screen in the open chat is read, unless one before it is still to be opened. */
  function markSeen() {
    if (!activeChat || !foreground || !isAtNewest || !isReady()) return;
    const row = rows.get(activeChat);
    const thread = threads.get(activeChat);
    if (!row || !thread?.rows.length) return;
    const position = seenSeqOf(row.conversation);
    // Oldest first.
    const unseen = thread.rows.filter((message) => message.seq > position).reverse();
    const unopened = unseen.findIndex((message) => !thread.views.has(message.id) || waitingForKey.has(message.id));
    const newest = unopened < 0 ? thread.rows[0].seq : unseen[unopened - 1]?.seq;
    if (!newest || (newest <= position && row.conversation.unread === 0)) return;
    receipts.seen(activeChat, newest);
    setRow({
      ...row,
      conversation: withReceipt(row.conversation, { userId, deliveredSeq: newest, seenSeq: newest }, userId),
      notifiedSeq: Math.max(row.notifiedSeq, newest),
    });
    deps.clearNotice(activeChat);
  }

  function markDelivered(row: StoredConversation) {
    const mine = row.conversation.members.find((member) => member.person.id === userId);
    if (mine) receipts.known(row.conversation.id, mine);
    if (row.window.syncedRev !== null) receipts.delivered(row.conversation.id, row.conversation.lastSeq);
  }

  /** Posts one notification for what is new in a chat nobody is looking at. */
  async function announce(conversationId: string): Promise<void> {
    const row = rows.get(conversationId);
    if (!row) return;
    const { conversation, notifiedSeq } = row;
    if (conversation.lastSeq <= notifiedSeq) return;
    // Recorded before the first wait, so two events cannot announce the same message.
    const next = { ...row, notifiedSeq: conversation.lastSeq };
    rows.set(conversationId, next);
    keep(store.putConversation(next));
    if (conversation.muted || conversation.unread === 0 || (foreground && activeChat === conversationId)) return;
    const seen = conversation.members.find((member) => member.person.id === userId)?.seenSeq ?? 0;
    const latest = await store.messages(conversationId, null, 10);
    // The new notification takes the old one's place, so it repeats what is still unread.
    const fresh = noticeMessages(latest, seen, userId);
    if (!fresh.some((message) => message.seq > notifiedSeq)) return;
    const lines: Array<{ id: string; senderName: string; body: MessageBody | null }> = [];
    for (const message of fresh) {
      if (!(await read(message)).trusted) await recheck(conversationId, message.epoch);
      const { body, trusted } = await read(message);
      lines.push({ id: message.id, senderName: nameOf(message.senderId), body: trusted ? body : null });
    }
    const title = chatTitle(conversation, conversation.kind === 'group' ? await keyring.title(conversation) : null, userId);
    // Opening them took a while: they may have been read, muted or deleted by now.
    const held = await store.messages(conversationId, null, 10);
    const current = rows.get(conversationId)?.conversation;
    if (!alive || !current || current.muted || current.unread === 0 || (foreground && activeChat === conversationId)) return;
    const left = new Set(noticeMessages(held, seenSeqOf(current), userId).map((message) => message.id));
    const notice = buildNotice({ id: conversationId, kind: conversation.kind, title, messages: lines.filter(({ id }) => left.has(id)) });
    if (notice) await deps.notify(notice);
  }

  // -------------------------------------------------------------------------
  // Sync
  // -------------------------------------------------------------------------

  const pulls = new Map<string, Promise<void>>();
  const pullAgain = new Set<string>();

  async function pullOnce(conversationId: string): Promise<void> {
    // A chat that changes faster than it is read finishes on the next event.
    for (let round = 0; round < 20; round++) {
      const row = rows.get(conversationId);
      if (!alive || !row) return;
      const plan = planPull(row.window, row.conversation.rev);
      if (plan.kind === 'none') break;
      const page = await api.messages(conversationId, plan.kind === 'latest' ? { limit: LATEST_PAGE } : { sinceRev: plan.sinceRev, limit: 100 });
      const current = rows.get(conversationId);
      if (!alive || !current) return;
      const applied = plan.kind === 'latest' ? applyLatest(page) : applyChanges(current.window, page);
      await store.putMessages(conversationId, applied.keep, plan.kind === 'latest');
      takeIn(applied.keep);
      const latest = rows.get(conversationId);
      if (!alive || !latest) return;
      let conversation = latest.conversation;
      for (const message of applied.keep) conversation = withMessage(conversation, message, message.rev, userId);
      // The last page says where the chat stands, unless an event arrived while it was read.
      const caughtUp = plan.kind === 'latest' || !page.hasMore;
      if (caughtUp && latest.conversation.rev === row.conversation.rev) conversation = { ...conversation, rev: page.rev };
      const window = {
        ...applied.window,
        syncedRev: Math.max(applied.window.syncedRev ?? 0, plan.kind === 'latest' ? 0 : (latest.window.syncedRev ?? 0)),
      };
      setRow({ ...latest, conversation, window });
      const thread = threads.get(conversationId);
      if (thread && (plan.kind === 'latest' || !thread.ready)) await loadThread(thread);
      else patchThread(conversationId, applied.keep);
    }
    await recount(conversationId);
    const row = rows.get(conversationId);
    if (row) markDelivered(row);
    await announce(conversationId);
  }

  /** A live message that overtook others leaves the unread count short; what is held says it exactly. */
  async function recount(conversationId: string): Promise<void> {
    for (;;) {
      const row = rows.get(conversationId);
      if (!alive || !row || (row.window.syncedRev ?? -1) < row.conversation.rev) return;
      const seen = myPosition(row.conversation, userId);
      if (row.window.oldestSeq > seen + 1 || row.conversation.lastSeq - seen > RECOUNT_MAX) return;
      const unread = countUnread(await store.messages(conversationId, null, RECOUNT_MAX), seen, userId);
      const latest = rows.get(conversationId);
      if (latest?.conversation !== row.conversation) continue;
      if (unread !== row.conversation.unread) setRow({ ...latest, conversation: { ...latest.conversation, unread } });
      return;
    }
  }

  /** Brings one chat up to its newest rev. Calls while it runs cause one more look. */
  function pull(conversationId: string): Promise<void> {
    const current = pulls.get(conversationId);
    if (current) {
      pullAgain.add(conversationId);
      return current;
    }
    const run = pullOnce(conversationId).finally(() => {
      pulls.delete(conversationId);
      if (pullAgain.delete(conversationId) && alive) return pull(conversationId);
    });
    pulls.set(conversationId, run);
    return run;
  }

  async function pullChanged(): Promise<void> {
    const recent = [...rows.values()].sort((a, b) => (a.conversation.updatedAt < b.conversation.updatedAt ? 1 : -1));
    const due = recent.filter(
      (row, index) =>
        planPull(row.window, row.conversation.rev).kind !== 'none' &&
        (row.window.syncedRev !== null || index < FIRST_SYNC_CHATS || threads.has(row.conversation.id)),
    );
    const queue = due.map((row) => row.conversation.id);
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined && alive; id = queue.shift()) await pull(id).catch(() => {});
    };
    await Promise.all(Array.from({ length: PULLS_AT_ONCE }, worker));
  }

  /** The newest message of each hidden direct chat when it was hidden. A later one brings the chat back. */
  let hidden: Record<string, number> = {};

  function setHidden(conversationId: string, lastSeq: number | null) {
    if ((hidden[conversationId] ?? null) === lastSeq) return;
    hidden = { ...hidden };
    if (lastSeq === null) delete hidden[conversationId];
    else hidden[conversationId] = lastSeq;
    setMeta('hidden', hidden);
  }

  /** The server still hands out a hidden chat by its id. A running call shows it too, or it could not ring. */
  const staysHidden = ({ id, lastSeq, call }: Conversation) => lastSeq <= (hidden[id] ?? -1) && !call;

  /** When each chat appeared here, so a list read before that does not remove it. */
  const addedAt = new Map<string, number>();

  function placeConversation(incoming: Conversation) {
    if (staysHidden(incoming)) return;
    setHidden(incoming.id, null);
    const held = rows.get(incoming.id);
    keyring.remember(incoming.members.map((member) => member.person));
    if (!held) addedAt.set(incoming.id, now());
    if (held && (held.conversation.epoch !== incoming.epoch || held.conversation.members.length !== incoming.members.length)) {
      keyring.expectNew(incoming.id);
      passes.delete(incoming.id);
    }
    const others = incoming.members.filter((member) => member.person.id !== userId);
    const partner = held?.partner ?? (incoming.kind === 'dm' && others.length === 1 ? others[0].person.id : undefined);
    setRow({
      conversation: mergeConversation(held?.conversation, incoming, userId),
      window: held?.window ?? EMPTY_WINDOW,
      notifiedSeq: held?.notifiedSeq ?? 0,
      ...(partner ? { partner } : {}),
    });
    // Read here, but the app closed before the server was told.
    const seen = held ? seenSeqOf(held.conversation) : 0;
    if (seen > seenSeqOf(incoming)) receipts.seen(incoming.id, seen);
    void publishThread(incoming.id);
  }

  async function dropConversation(conversationId: string): Promise<void> {
    if (!rows.delete(conversationId)) return;
    chatSigs.delete(conversationId);
    passes.delete(conversationId);
    keyring.forget(conversationId);
    deps.clearNotice(conversationId);
    void publishChats();
    setDraft(conversationId, '');
    await forgetFiles({ chat: conversationId }).catch(() => {});
    await outbox.discardChat(conversationId);
    await store.removeConversation(conversationId);
    void publishThread(conversationId);
  }

  async function refreshConversation(conversationId: string): Promise<void> {
    let conversation: Conversation;
    try {
      conversation = await api.conversation(conversationId);
    } catch (error) {
      // Not a member any more, or it never existed: the server does not say which.
      if (statusOf(error) === 404) return dropConversation(conversationId);
      throw error;
    }
    if (alive) placeConversation(conversation);
  }

  async function refreshPeople(): Promise<void> {
    const list = await api.friends();
    if (!alive) return;
    const before = keyring.version();
    keyring.remember([...list.friends, ...list.incoming, ...list.outgoing]);
    if (keyring.version() !== before) publishThreads();
    people = { friends: list.friends, incoming: list.incoming, outgoing: list.outgoing };
    peopleLoading = false;
    setMeta('friends', people);
    emit('people');
    void publishChats();
  }

  let baselined = false;

  async function refreshChats(): Promise<void> {
    const startedAt = now();
    const hiddenBefore = new Set(Object.keys(hidden));
    try {
      const current = new Set<string>();
      let before: string | undefined;
      let pages = 0;
      for (;;) {
        const page = await api.conversations(before);
        if (!alive) return;
        pages++;
        for (const conversation of page.conversations) {
          current.add(conversation.id);
          // The list leaves hidden chats out, so another device opened this one again.
          if (hiddenBefore.has(conversation.id)) setHidden(conversation.id, null);
          placeConversation(conversation);
        }
        if (!page.hasMore || !page.next || page.next === before) break;
        before = page.next;
      }
      for (const id of [...rows.keys()]) {
        if (current.has(id) || (addedAt.get(id) ?? 0) >= startedAt) continue;
        // A chat can move from one page to another while they are read, so it is asked for by name.
        if (pages > 1) await refreshConversation(id).catch(() => {});
        else await dropConversation(id);
      }
      if (!baselined) {
        // On a new phone everything is old news.
        baselined = true;
        rows.forEach((row) => rows.set(row.conversation.id, { ...row, notifiedSeq: row.conversation.lastSeq }));
        rows.forEach((row) => keep(store.putConversation(row)));
        setMeta('baseline', true);
      }
      chatsError = null;
    } catch (error) {
      chatsError = messageOf(error);
      throw error;
    } finally {
      chatsLoading = false;
      void publishChats();
    }
    await pullChanged();
  }

  let refreshing: Promise<void> | null = null;
  let refreshedAt = 0;

  /** Reads people and chats again and catches up on every changed chat. */
  function refreshAll(): Promise<void> {
    refreshing ??= (async () => {
      refreshedAt = now();
      await Promise.all([
        refreshPeople().finally(() => {
          peopleLoading = false;
          emit('people');
        }),
        refreshChats(),
      ]);
      void publishThreads();
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  /** The server's copy of one message, from the socket or as the reply to a change. */
  function receiveMessage(message: SocialMessage, rev: number): void {
    const row = rows.get(message.conversationId);
    if (!row) {
      keep(refreshConversation(message.conversationId).then(() => pull(message.conversationId)));
      return;
    }
    const applied = applyLive(row.window, message, rev);
    takeIn([message]);
    if (applied.keep.length) {
      const { syncedRev } = row.window;
      store.putMessages(message.conversationId, applied.keep).catch(() => {
        // The phone does not have it, so it is asked for again from where it did.
        const current = rows.get(message.conversationId);
        if (!alive || !current || syncedRev === null) return;
        setRow({ ...current, window: { ...current.window, syncedRev: Math.min(syncedRev, current.window.syncedRev ?? syncedRev) } });
        keep(pull(message.conversationId));
      });
      patchThread(message.conversationId, applied.keep);
    }
    const next = { ...row, window: applied.window, conversation: withMessage(row.conversation, message, rev, userId) };
    setRow(next);
    typing.set(message.conversationId, message.senderId, false);
    if (applied.resync) keep(pull(message.conversationId));
    else {
      markDelivered(next);
      if (message.conversationId === activeChat) markSeen();
      keep(announce(message.conversationId));
    }
  }

  /** After an edit, a delete or a reaction. */
  const settle = ({ message }: { message: SocialMessage }) => receiveMessage(message, message.rev);

  // -------------------------------------------------------------------------
  // Epochs
  // -------------------------------------------------------------------------

  /** The members' profiles, this account included. */
  const membersOf = (conversation: Conversation) => conversation.members.map((member) => member.person);

  async function moveEpoch(conversationId: string): Promise<void> {
    const { conversation } = openRow(conversationId);
    const epoch = conversation.epoch + 1;
    const title = conversation.kind === 'group' ? await keyring.title(conversation, true) : null;
    const { input, key } = await keyring.sealEpoch(conversationId, epoch, membersOf(conversation), title);
    try {
      await api.moveEpoch(conversationId, input);
    } catch (error) {
      // Any conflict here means the epoch or the members moved first.
      if (statusOf(error) === 409 && !epochConflict(error)) throw Object.assign(new Error(messageOf(error)), { status: 409, code: 'stale_epoch' });
      throw error;
    }
    keyring.adopt(conversationId, epoch, key);
    const row = rows.get(conversationId);
    if (row) {
      setRow({
        ...row,
        conversation: {
          ...row.conversation,
          epoch,
          needsRotation: false,
          titleCiphertext: input.titleCiphertext,
          titleEpoch: input.titleCiphertext ? epoch : null,
        },
      });
    }
  }

  const moving = new Map<string, Promise<void>>();

  function epochSource(conversationId: string): EpochSource {
    return {
      async current() {
        let { conversation } = openRow(conversationId);
        const usable = () => (conversation.needsRotation ? null : keyring.sendingKey(conversationId, conversation.epoch));
        let key = await usable();
        if (!key && !conversation.needsRotation) {
          await recheck(conversationId, conversation.epoch);
          ({ conversation } = openRow(conversationId));
          key = await usable();
        }
        if (key) return { epoch: conversation.epoch, key };
        const run = moving.get(conversationId) ?? moveEpoch(conversationId).finally(() => moving.delete(conversationId));
        moving.set(conversationId, run);
        await run;
        const moved = rowOf(conversationId).conversation.epoch;
        const next = await keyring.sendingKey(conversationId, moved);
        if (!next) throw Object.assign(new Error('Encryption keys changed. Try again.'), { status: 409, code: 'stale_epoch' });
        return { epoch: moved, key: next };
      },
      async refresh(code) {
        keyring.expectNew(conversationId);
        await refreshConversation(conversationId);
        const row = rows.get(conversationId);
        if (code === 'needs_rotation' && row && !row.conversation.needsRotation) {
          setRow({ ...row, conversation: { ...row.conversation, needsRotation: true } });
        }
      },
    };
  }

  const underEpoch = <T,>(conversationId: string, attempt: (epoch: number, key: Uint8Array) => Promise<T>) =>
    withEpoch(epochSource(conversationId), attempt);

  /** Changes who is in a group: the request carries the whole next epoch, sealed to exactly who remains. */
  async function changeMembers(
    conversationId: string,
    membersAfter: (conversation: Conversation) => SocialPerson[],
    request: (input: Parameters<SocialApi['moveEpoch']>[1]) => Promise<unknown>,
  ): Promise<void> {
    if (rowOf(conversationId).conversation.kind !== 'group') throw new Error('Only a group can change its members.');
    const made = await withEpoch(
      {
        // The next epoch is made here, so the current key is not needed.
        current: async () => ({ epoch: rowOf(conversationId).conversation.epoch, key: new Uint8Array(0) }),
        refresh: epochSource(conversationId).refresh,
      },
      async (current) => {
        const { conversation } = rowOf(conversationId);
        const sealed = await keyring.sealEpoch(conversationId, current + 1, membersAfter(conversation), await keyring.title(conversation, true));
        await request(sealed.input);
        return { epoch: current + 1, key: sealed.key };
      },
    );
    keyring.adopt(conversationId, made.epoch, made.key);
    await refreshConversation(conversationId);
    await pull(conversationId);
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  const preparing = new Map<string, Promise<void>>();

  /** Seals one message's files soon after they were picked, so nothing readable waits for a connection. */
  function prepareItem(id: string): Promise<void> {
    const run = preparing.get(id) ?? prepareFiles(id).finally(() => preparing.delete(id));
    preparing.set(id, run);
    return run;
  }

  async function prepareFiles(id: string): Promise<void> {
    for (let index = 0; ; index++) {
      const entry = outbox.get(id)?.body.media[index];
      if (!entry) return;
      if (entry.prepared && (await media.exists(entry.prepared.file))) continue;
      const prepared = await media.prepare(entry.attachment, `${id}-${index}`);
      const body = outbox.get(id)?.body;
      // Discarded meanwhile, before these files existed.
      if (!body) return media.discard([prepared.file, prepared.plain, entry.attachment.uri]);
      await outbox.update(id, {
        ...body,
        media: body.media.map((current, at) => (at === index ? { attachment: current.attachment, prepared } : current)),
      });
      await media.discard([entry.attachment.uri]);
    }
  }

  async function sendItem(item: OutgoingItem<OutgoingBody>, update: (body: OutgoingBody) => Promise<void>): Promise<void> {
    openRow(item.conversationId);
    await prepareItem(item.id);
    const ready = outbox.get(item.id);
    if (!ready) return;
    let { body } = ready;
    const change = async (index: number, entry: OutgoingMedia) => {
      body = { ...body, media: body.media.map((current, at) => (at === index ? entry : current)) };
      await update(body);
    };
    for (let index = 0; index < body.media.length; index++) {
      let entry = body.media[index];
      if (!entry.uploaded || now() - entry.uploaded.at > UPLOAD_VALID_MS) {
        const { id, uploadUrl } = await api.startMedia({ conversationId: item.conversationId, sizeBytes: entry.prepared!.sealedBytes });
        await media.upload(uploadUrl, entry.prepared!.file, 'application/octet-stream');
        entry = { ...entry, uploaded: { id, at: now() } };
        await change(index, entry);
      }
    }
    // Discarded while its files were uploading.
    if (!outbox.get(item.id)) return;
    const refs: MediaRef[] = body.media.map((entry) => ({ ...entry.prepared!.ref, id: entry.uploaded!.id }));
    // Before sending: the socket may bring the message back sooner than the reply does.
    for (const { prepared, uploaded } of body.media) {
      if (localFiles.has(uploaded!.id)) continue;
      const uri = await media.adopt(uploaded!.id, prepared!, { chat: item.conversationId, message: item.id }).catch(() => null);
      if (uri) localFiles.set(uploaded!.id, uri);
    }
    const content: MessageBody = {
      v: 1,
      text: body.text,
      ...(refs.length ? { media: refs } : {}),
      ...(body.replyTo ? { replyTo: body.replyTo } : {}),
    };
    const message = await underEpoch(item.conversationId, (epoch, key) =>
      api.sendMessage(item.conversationId, {
        id: item.id,
        epoch,
        ciphertext: encryptMessage(key, content, { conversationId: item.conversationId, epoch, senderId: userId, messageId: item.id }, random),
        mediaIds: refs.map((ref) => ref.id),
      }),
    ).catch(async (error: unknown) => {
      // The server no longer has a file, so trying again must upload it again.
      if (refs.length && statusOf(error) === 400) {
        await update({ ...body, media: body.media.map(({ attachment, prepared }) => ({ attachment, prepared })) });
      }
      throw error;
    });
    receiveMessage(message, message.rev);
  }

  const outbox = createMessageOutbox<OutgoingBody>({
    save: (item) => {
      const { id, conversationId, position } = item;
      return store.putOutgoing({ id, conversationId, position, sealed: sealer.seal(item) });
    },
    remove: async (item) => {
      await store.removeOutgoing(item.id);
      // The picker's and the recorder's copies too: they are not encrypted.
      await media.discard(
        item.body.media.flatMap(({ attachment, prepared }) => [attachment.uri, ...(prepared ? [prepared.file, prepared.plain] : [])]),
      );
    },
    send: sendItem,
    schedule,
    random: () => random(1)[0] / 256,
    onChange: (conversationId) => {
      void publishThread(conversationId);
      void publishChats();
    },
  });

  async function findMessage(messageId: string): Promise<SocialMessage> {
    const message = await store.message(messageId);
    if (!message) throw new Error('This message is no longer available.');
    return message;
  }

  // -------------------------------------------------------------------------
  // The live socket
  // -------------------------------------------------------------------------

  const passes = new Map<string, { pass: string; until: number }>();
  const callListeners = new Set<Parameters<SocialCallBridge['onEvent']>[0]>();
  const signalListeners = new Set<Parameters<SocialCallBridge['onSignal']>[0]>();
  const connectionListeners = new Set<Parameters<SocialCallBridge['onConnection']>[0]>();
  /** Calls this phone is in. They keep the socket open in the background. */
  const activeCalls = new Set<string>();
  /** Signals are only useful in the order they were made. */
  let incoming: Promise<unknown> = Promise.resolve();
  let outgoing: Promise<unknown> = Promise.resolve();

  async function passFor(conversationId: string): Promise<string> {
    const held = passes.get(conversationId);
    if (held && held.until > now()) return held.pass;
    const { pass, expiresAt } = await api.pass(conversationId);
    passes.set(conversationId, { pass, until: instant(expiresAt) - 120_000 });
    return pass;
  }

  const openSession = async (): Promise<string> => (await api.live(await deps.deviceId())).url;

  let cancelRewatch: (() => void) | null = null;

  /** Asks for the presence of people in the most recent chats and the open one. */
  async function watch(): Promise<void> {
    if (!socket.connected || !me?.profile?.showOnline) return;
    const ids = [...new Set([...(activeChat ? [activeChat] : []), ...chats.slice(0, WATCHED_CHATS).map((chat) => chat.id)])];
    const list: string[] = [];
    for (const id of ids) {
      const pass = rows.has(id) ? await passFor(id).catch(() => null) : null;
      if (pass) list.push(pass);
    }
    if (list.length) socket.send({ t: 'watch', passes: list });
    cancelRewatch?.();
    cancelRewatch = schedule(REWATCH_MS, () => void watch());
  }

  function setCall(call: CallSummary) {
    if (call.status === 'ended') activeCalls.delete(call.id);
    const row = rows.get(call.conversationId);
    if (row) setRow({ ...row, conversation: { ...row.conversation, call: call.status === 'ended' ? null : call } });
    else keep(refreshConversation(call.conversationId));
    syncSocket();
  }

  async function receiveSignal(event: Extract<LiveServerEvent, { t: 'signal' }>): Promise<void> {
    const { conversationId, callId, fromUserId, fromDeviceId, epoch } = event;
    const isCurrent = () => rows.get(conversationId)?.conversation.epoch === epoch;
    if (!isCurrent()) await recheck(conversationId, epoch);
    const usable = () => (isCurrent() ? keyring.sendingKey(conversationId, epoch) : null);
    let key = await usable();
    if (!key && isCurrent()) {
      await recheck(conversationId, epoch);
      key = await usable();
    }
    // Refused outright: with a key of the server's own, whoever holds it could answer for the other person.
    const row = rows.get(conversationId);
    if (!key || !row || !isCurrent() || closedReason(row)) return;
    const from = row.conversation.members.find((member) => member.person.id === fromUserId)?.person;
    if (!from) return;
    const parsed = callSignalSchema.safeParse(
      decryptCallSignal(key, event.data, {
        conversationId: event.conversationId,
        epoch: event.epoch,
        callId: event.callId,
        fromUserId: event.fromUserId,
        fromDeviceId: event.fromDeviceId,
        toUserId: userId,
      }),
    );
    if (!parsed.success) return;
    const keyChanged = keyring.keyChanged(from);
    signalListeners.forEach((listener) => listener({ conversationId, callId, fromUserId, fromDeviceId, keyChanged, signal: parsed.data }));
  }

  function receive(event: LiveServerEvent) {
    if (!isReady()) return;
    switch (event.t) {
      case 'message':
        return receiveMessage(event.message, event.rev);
      case 'receipt': {
        const row = rows.get(event.conversationId);
        if (!row) return;
        setRow({ ...row, conversation: withReceipt(row.conversation, event, userId) });
        void publishThread(event.conversationId);
        return;
      }
      case 'conversation':
        return keep(refreshConversation(event.conversationId).then(() => pull(event.conversationId)));
      case 'people':
        // It may be this account's own profile, or its key replaced by another device.
        return keep(Promise.all([refreshMe(), refreshPeople(), refreshChats()]));
      case 'link':
        return keep(refreshLinks());
      case 'call':
        setCall(event.call);
        callListeners.forEach((listener) => listener(event));
        return;
      case 'typing':
        return typing.set(event.conversationId, event.userId, event.on);
      case 'presence':
        if (event.online) online.add(event.userId);
        else online.delete(event.userId);
        void publishChats();
        return;
      case 'signal':
        incoming = incoming.then(() => receiveSignal(event)).catch(() => {});
        return;
    }
  }

  const socket = createLiveSocket({
    address: openSession,
    open: deps.openSocket,
    onEvent: receive,
    schedule,
    random: () => random(1)[0] / 256,
    now,
    onState(connected) {
      if (connected) {
        // Whatever happened while it was down is read now; events from here on are live. A read
        // that began before the socket opened may have missed some, so it does not count.
        if (foreground && isReady()) keep(refreshLinks());
        keep((refreshing ?? Promise.resolve()).catch(() => {}).then(refreshAll).then(watch));
        keep(receipts.flush());
        void outbox.kick();
      } else {
        online.clear();
        typing.reset();
        void publishChats();
        poll();
      }
      connectionListeners.forEach((listener) => listener(connected));
    },
  });

  let cancelPoll: (() => void) | null = null;

  /** Reads the list on a timer while the app is open without a socket. */
  function poll(delayMs = POLL_MS) {
    cancelPoll?.();
    cancelPoll = null;
    if (!foreground || !isReady()) return;
    cancelPoll = schedule(delayMs, () => {
      cancelPoll = null;
      if (!foreground || socket.connected || !isReady()) return;
      keep(refreshAll());
      void outbox.kick();
      poll();
    });
  }

  function syncSocket() {
    if (isReady() && (foreground || activeCalls.size > 0)) socket.start();
    else socket.stop();
  }

  const typingSender = createTypingSender({
    now,
    schedule,
    send(conversationId, on) {
      if (!socket.connected || !me?.profile?.showOnline) return;
      keep(passFor(conversationId).then((pass) => socket.send({ t: 'typing', pass, on })));
    },
  });

  // -------------------------------------------------------------------------
  // Identity
  // -------------------------------------------------------------------------

  let started = false;

  /** Without the key nothing can be sent or read. */
  function pause() {
    started = false;
    outbox.stop();
    syncSocket();
  }

  /** Starts everything that needs the key, once. */
  function begin() {
    if (!started) {
      started = true;
      outbox.start();
    }
    syncSocket();
    // The socket usually opens within a second and reads the list itself.
    if (foreground && !socket.connected) poll(refreshedAt === 0 ? 0 : 4_000);
  }

  async function applyMe(next: SocialMe): Promise<void> {
    me = next;
    setMeta('me', next);
    const { profile, suggested } = next;
    if (!profile || !profile.publicKey) {
      setStatus({
        state: 'setup',
        suggested: {
          name: profile?.name ?? suggested.name,
          username: profile?.username ?? suggested.username,
          avatarUrl: profile?.avatarUrl ?? suggested.avatarUrl,
        },
      });
      pause();
      return;
    }
    if (!identity || identity.publicKey !== profile.publicKey) {
      // Another device started over, or the server is wrong. The key stays until another takes its
      // place: one false answer must not cost every old message.
      setStatus({ state: 'locked' });
      pause();
      return;
    }
    setStatus({ state: 'ready', me: profile });
    begin();
    keep(checkCode());
  }

  let retryMe = 0;
  let checkedMeAt = 0;
  let cancelRetryMe: (() => void) | null = null;

  /** Rises with every new key, so a profile read before it cannot call the key wrong. */
  let identityChanges = 0;
  let isPublishing = false;

  async function refreshMe(): Promise<void> {
    cancelRetryMe?.();
    cancelRetryMe = null;
    const before = identityChanges;
    try {
      const next = await api.me();
      if (!alive || isPublishing) return;
      if (before !== identityChanges) return await refreshMe();
      retryMe = 0;
      checkedMeAt = now();
      await applyMe(next);
    } catch (error) {
      if (!alive) return;
      // A server without friends and messages.
      if (statusOf(error) === 404) {
        setStatus({ state: 'off' });
        pause();
        return;
      }
      if (status.state === 'loading') {
        cancelRetryMe = schedule(Math.min(2_000 * 2 ** retryMe++, 60_000), () => {
          if (foreground) keep(refreshMe());
        });
      }
      throw error;
    }
  }

  async function takeIdentity(next: Identity): Promise<void> {
    await deps.seed.write(next.seed);
    const before = identity?.publicKey;
    identity = next;
    if (before && before !== next.publicKey) keep(keyring.replaceOwn(personOf(userId), before, next.publicKey));
    identityChanges++;
  }

  /** The code to show until the person says they saved it. */
  let unsavedCode: string | null = null;
  /** Whether the server is known to hold this account's seed under the stored code. */
  let isCodeChecked = false;

  function showCode(code: string | null) {
    isCodeChecked = true;
    if (code === unsavedCode) return;
    unsavedCode = code;
    emit('code');
  }

  /**
   * A code whose request got no answer, or that another device has replaced since, may open
   * nothing. So one left from before is tried against the server's copy before it is shown.
   */
  async function checkCode(): Promise<void> {
    if (isCodeChecked || !isReady()) return;
    const held = await deps.code.read();
    if (!held) return showCode(null);
    const { recovery } = await api.recovery();
    if (isCodeChecked || !recovery) return;
    const code = held.split('\n').find((candidate) => {
      try {
        openRecoverySeed(recovery, candidate, userId);
        return true;
      } catch {
        return false;
      }
    });
    await (code ? deps.code.write(code) : deps.code.clear());
    showCode(code ?? null);
  }

  /** Stores a key on the server together with its seed sealed under a new recovery code. */
  async function publishIdentity(next: Identity, replacesVersion: number): Promise<{ recoveryCode: string }> {
    const recoveryCode = createRecoveryCode(random);
    const before = await deps.code.read();
    // On the phone before the server has it: a lost answer, or a closed screen, must not lose the code.
    // Beside the one before it, which still counts if this request never arrives.
    await deps.code.write(before ? `${before}\n${recoveryCode}` : recoveryCode);
    try {
      await api.saveKey({
        publicKey: next.publicKey,
        recovery: sealSeedForRecovery(next.seed, recoveryCode, userId, random),
        replacesVersion,
      });
    } catch (error) {
      const status = statusOf(error);
      if (status !== null && status >= 400 && status < 500) await (before ? deps.code.write(before) : deps.code.clear());
      else {
        showCode(null);
        isCodeChecked = false;
      }
      throw error;
    }
    // Both are on the phone already, so a failure here loses nothing.
    await deps.code.write(recoveryCode).catch(() => {});
    showCode(recoveryCode);
    return { recoveryCode };
  }

  async function replaceIdentity(): Promise<{ recoveryCode: string }> {
    const next = createIdentity(random);
    const version = me?.profile?.keyVersion ?? 0;
    // Saved first: a key the server has and this phone lost would lock the account out.
    const before = identity;
    let result: { recoveryCode: string };
    isPublishing = true;
    try {
      await takeIdentity(next);
      result = await publishIdentity(next, version);
    } catch (error) {
      // Without an answer the server may have it. Reading the profile tells which key stands.
      if (statusOf(error) !== 0) {
        identity = before;
        await (before ? deps.seed.write(before.seed) : deps.seed.clear()).catch(() => {});
      }
      throw error;
    } finally {
      isPublishing = false;
      identityChanges++;
    }
    await refreshMe().catch(async () => {
      if (!me?.profile) return;
      await applyMe({ ...me, hasRecovery: true, profile: { ...me.profile, publicKey: next.publicKey, keyVersion: version + 1 } });
    });
    return result;
  }

  async function saveAvatar(picture: Attachment | null): Promise<void> {
    if (!picture) {
      await api.saveMe({ avatarKey: null });
      return;
    }
    const { file, mime, bytes } = await media.avatar(picture);
    try {
      const { key, uploadUrl } = await api.startAvatar({ mime, sizeBytes: bytes });
      await media.upload(uploadUrl, file, mime);
      await api.saveMe({ avatarKey: key });
    } finally {
      await media.discard([file]);
    }
  }

  let links: Awaited<ReturnType<typeof api.links>> = [];
  let linkRead = 0;
  let linkViews: PendingLink[] = [];

  async function refreshLinks(): Promise<PendingLink[]> {
    const { publicKey } = requireReady().identity;
    const version = ++linkRead;
    const incoming = await api.links();
    if (version !== linkRead || !isReady() || identity?.publicKey !== publicKey) return linkViews;
    links = incoming;
    linkViews = links.flatMap(({ id, publicKey: linkKey, createdAt, name, expiresAt }) => {
      try {
        return [{ id, name, expiresAt, checkCode: linkCheckCode(linkKey, publicKey, userId), createdAt }];
      } catch {
        // Not a real key, so there is nothing to approve.
        return [];
      }
    });
    emit('links');
    return linkViews;
  }

  const dropLink = (id: string) => {
    linkRead++;
    links = links.filter((link) => link.id !== id);
    linkViews = linkViews.filter((link) => link.id !== id);
    emit('links');
  };

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  async function createConversation(kind: 'dm' | 'group', memberIds: string[], title: string | null): Promise<string> {
    requireReady();
    const id = createId(random);
    const make = async () => {
      const { input, key } = await keyring.sealEpoch(id, 1, [personOf(userId), ...memberIds.map(friend)], title);
      return { conversation: await api.createConversation({ id, kind, memberIds, keys: input }), key };
    };
    const { conversation, key } = await make().catch(async (error: unknown) => {
      if (!epochConflict(error)) throw error;
      // Someone's key is newer than the one held here.
      await refreshPeople();
      return make();
    });
    const others = conversation.members.map((member) => member.person.id).filter((memberId) => memberId !== userId);
    if (kind === 'dm' && (conversation.kind !== 'dm' || others.length !== 1 || others[0] !== memberIds[0])) {
      throw new Error('This chat has someone else in it, so it wasn’t opened.');
    }
    // An existing DM comes back under its own id, with keys of its own.
    if (conversation.id === id) keyring.adopt(id, 1, key);
    setHidden(conversation.id, null);
    placeConversation(conversation);
    keep(pull(conversation.id));
    return conversation.id;
  }

  function friend(id: string): SocialPerson {
    const person = people.friends.find((candidate) => candidate.id === id) ?? keyring.person(id);
    if (!person) throw new Error('Add this person as a friend first.');
    return person;
  }

  const afterPeopleChange = async () => {
    await Promise.all([refreshPeople(), refreshChats()]);
  };

  function safetyCodeOf(id: string): string {
    const { identity: current } = requireReady();
    const publicKey = keyring.person(id)?.publicKey;
    if (!publicKey) throw new Error('They haven’t finished setting up messages yet.');
    return safetyCode({ userId, publicKey: current.publicKey }, { userId: id, publicKey });
  }

  type Found = { text: string; attachments: Attachment[] };
  let finding: Promise<Found> = Promise.resolve({ text: '', attachments: [] });

  /** What goes out for a message that may be a link to a GIF: a link naming the file, the file, or the text as it is. */
  async function findGif(text: string): Promise<Found> {
    try {
      if (gifPage(text)) return { text: (await api.gifPage(text)) ?? text, attachments: [] };
      const uri = gifElsewhere(text);
      const bytes = uri ? await api.gifSize(uri) : null;
      if (uri && bytes && bytes <= MEDIA_LIMITS.gif.maxBytes) return { text: '', attachments: [{ kind: 'gif', uri, mime: 'image/gif' }] };
    } catch {
      // Sent as a plain link.
    }
    return { text, attachments: [] };
  }

  const actions: SocialActions = {
    async createProfile({ username, name, bio, avatar }) {
      await api.saveMe({ username, name, ...(bio === undefined ? {} : { bio: bio || null }) });
      // A failed picture must not stop the rest.
      if (avatar) await saveAvatar(avatar).catch(() => {});
      me = await api.me();
      return replaceIdentity();
    },

    async updateProfile(input) {
      const { username, name, bio, readReceipts, showOnline } = input;
      await api.saveMe({ username, name, bio, readReceipts, showOnline });
      await refreshMe();
      void publishChats();
      publishThreads();
    },

    async setAvatar(picture) {
      await saveAvatar(picture);
      await refreshMe();
    },

    async recover(code) {
      if (!normalizeRecoveryCode(code)) throw new Error('A recovery code has 28 letters and numbers.');
      const { recovery, publicKey } = await api.recovery().catch((error: unknown) => {
        throw statusOf(error) === 404 ? new Error('This account has no recovery code.') : error;
      });
      if (!recovery) throw new Error('This account has no recovery code.');
      let next: Identity;
      try {
        next = identityFromSeed(openRecoverySeed(recovery, code, userId));
      } catch {
        throw new Error('That recovery code isn’t right.');
      }
      if (next.publicKey !== publicKey) throw new Error('That recovery code is no longer valid.');
      await takeIdentity(next);
      await refreshMe();
    },

    async newRecoveryCode() {
      const { identity: current } = requireReady();
      const { recoveryCode } = await publishIdentity(current, me?.profile?.keyVersion ?? 0);
      await refreshMe().catch(() => {});
      return recoveryCode;
    },

    async confirmRecoveryCode() {
      await deps.code.clear();
      showCode(null);
    },

    async startLink() {
      const accountKey = me?.profile?.publicKey;
      if (!accountKey) throw new Error('No other device has set this up yet.');
      const link = createLinkKey(random);
      const checkCode = linkCheckCode(link.publicKey, accountKey, userId);
      const { id } = await api.startLink(link.publicKey);
      const until = now() + LINK_VALID_MS;
      let cancelled = false;
      let cancelTimer: (() => void) | null = null;
      let stop: (error: Error) => void = () => {};
      const done = new Promise<void>((resolve, reject) => {
        stop = reject;
        const look = async () => {
          if (cancelled || !alive) return;
          try {
            const { box } = await api.link(id);
            if (cancelled) return;
            if (box) {
              await takeIdentity(identityFromSeed(openLinkSeed(box, link, accountKey, userId)));
              await refreshMe();
              return resolve();
            }
          } catch (error) {
            const code = statusOf(error);
            if (code === 404) return reject(new Error('The request was refused or ran out.'));
            // A dropped connection is tried again; a bad box is not.
            if (code === null) return reject(error instanceof Error ? error : new Error(messageOf(error)));
          }
          if (now() > until) return reject(new Error('The request ran out. Try again.'));
          cancelTimer = schedule(LINK_POLL_MS, () => void look());
        };
        cancelTimer = schedule(LINK_POLL_MS, () => void look());
      });
      // The screen may be gone before this settles.
      done.catch(() => {});
      return {
        checkCode,
        done,
        cancel() {
          if (cancelled) return;
          cancelled = true;
          cancelTimer?.();
          stop(new Error('Cancelled'));
          keep(api.removeLink(id));
        },
      };
    },

    pendingLinks: refreshLinks,

    async approveLink(id, code) {
      const { identity: current } = requireReady();
      // Only a key whose digits were on screen: fetching it again could bring another one.
      const link = links.find((candidate) => candidate.id === id);
      if (!link || (code !== undefined && linkCheckCode(link.publicKey, current.publicKey, userId) !== code)) {
        throw new Error('This request ran out.');
      }
      await api.approveLink(id, sealSeedForLink(current.seed, link.publicKey, userId, random));
      dropLink(id);
    },

    async refuseLink(id) {
      await api.removeLink(id);
      dropLink(id);
    },

    startOver: replaceIdentity,

    async findPerson(username) {
      try {
        const found = await api.person(username.trim().replace(/^@/, '').toLowerCase());
        if (found.person.id !== userId) keyring.remember([found.person]);
        return found;
      } catch (error) {
        if (statusOf(error) === 404) return null;
        throw error;
      }
    },
    async requestFriend(id) {
      await api.requestFriend(id);
      await refreshPeople();
    },
    async acceptFriend(id) {
      await api.acceptFriend(id);
      await refreshPeople();
    },
    async removeFriend(id) {
      await api.removeFriend(id);
      await afterPeopleChange();
    },
    async block(id) {
      await api.block(id);
      await afterPeopleChange();
    },
    async unblock(id) {
      await api.unblock(id);
      await afterPeopleChange();
    },
    blocked: () => api.blocks(),
    async report(id, reason, note) {
      await api.report({ userId: id, reason, ...(note?.trim() ? { note: note.trim() } : {}) });
    },
    safetyCode: async (id) => safetyCodeOf(id),
    async trustKey(id, code) {
      // Nothing is waited for in between, so the key accepted is the one compared.
      if (code !== safetyCodeOf(id)) throw new Error('The code changed again. Compare the new one.');
      await keyring.trust(id);
      void publishChats();
      publishThreads();
    },

    async openDirect(id) {
      const existing = [...rows.values()].find(
        ({ conversation, partner }) =>
          conversation.kind === 'dm' && (partner ? partner === id : conversation.members.some((member) => member.person.id === id)),
      );
      return existing ? existing.conversation.id : createConversation('dm', [id], null);
    },
    createGroup: async (title, userIds) => createConversation('group', userIds, title.trim() || null),
    async renameGroup(id, title) {
      const name = title.trim();
      await underEpoch(id, (epoch, key) =>
        api.updateConversation(id, { title: { epoch, ciphertext: name ? encryptTitle(key, name, id, epoch, random) : null } }),
      );
      await refreshConversation(id);
      await pull(id);
    },
    async addMembers(id, userIds) {
      const added = userIds.map(friend);
      await changeMembers(
        id,
        (conversation) => {
          const current = membersOf(conversation);
          return [...current, ...added.filter((person) => !current.some((member) => member.id === person.id))];
        },
        (keys) => api.addMembers(id, { userIds, keys }),
      );
    },
    async removeMember(id, memberId) {
      await changeMembers(
        id,
        (conversation) => membersOf(conversation).filter((person) => person.id !== memberId),
        (keys) => api.removeMember(id, memberId, keys),
      );
    },
    async setRole(id, memberId, role) {
      await api.setRole(id, memberId, role);
      await refreshConversation(id);
    },
    async leave(id) {
      await api.leaveConversation(id);
      const row = rows.get(id);
      if (row?.conversation.kind === 'dm') setHidden(id, row.conversation.lastSeq);
      await dropConversation(id);
    },
    async setMuted(id, muted) {
      await api.updateConversation(id, { muted });
      const row = rows.get(id);
      if (row) setRow({ ...row, conversation: { ...row.conversation, muted } });
    },
    async setCompare(id, compare) {
      await api.updateConversation(id, { compare });
      await refreshConversation(id);
      await pull(id);
    },

    async send(id, { text, attachments: picked = [], replyTo }) {
      requireReady();
      openRow(id);
      const trimmed = text.trim();
      if (!trimmed && !picked.length) return;
      if (trimmed.length > SOCIAL_LIMITS.messageText) {
        throw new Error(`Messages can have up to ${SOCIAL_LIMITS.messageText.toLocaleString()} characters.`);
      }
      if (picked.length > SOCIAL_LIMITS.mediaPerMessage) {
        throw new Error(`Send up to ${SOCIAL_LIMITS.mediaPerMessage} files at a time.`);
      }
      for (const attachment of picked) await media.check(attachment);
      // In turn, so what is written after a GIF does not overtake it.
      finding = finding.then(() => (picked.length ? { text: trimmed, attachments: picked } : findGif(trimmed)));
      const { text: words, attachments } = await finding;
      const itemId = createId(random);
      const held: Attachment[] = [];
      try {
        for (const attachment of attachments) held.push(await media.hold(attachment, `${itemId}-${held.length}`));
        await outbox.add({
          id: itemId,
          conversationId: id,
          createdAt: new Date(now()).toISOString(),
          body: { text: words, ...(replyTo ? { replyTo } : {}), media: held.map((attachment) => ({ attachment })) },
        });
      } catch (error) {
        // The picked files stay, for the person to try again with.
        await media.discard(held.map(({ uri }) => uri));
        throw error;
      }
      if (!held.length) return;
      keep(prepareItem(itemId));
      await media.discard(attachments.map(({ uri }) => uri));
    },
    dropFiles: (uris) => keep(media.discard(uris)),
    retry: (id) => keep(outbox.retry(id)),
    discard: (id) => keep(outbox.discard(id)),
    async edit(messageId, text) {
      const message = await findMessage(messageId);
      const { body, trusted } = await read(message);
      if (!body || !trusted) throw new Error('This message can’t be edited.');
      const next = { ...body, text: text.trim() };
      if (!next.text && !next.media?.length) throw new Error('Write something, or delete the message.');
      const reply = await underEpoch(message.conversationId, (epoch, key) =>
        api.editMessage(messageId, {
          epoch,
          ciphertext: encryptMessage(key, next, { conversationId: message.conversationId, epoch, senderId: userId, messageId }, random),
        }),
      );
      settle(reply);
    },
    async remove(messageId) {
      if (outbox.get(messageId)) return outbox.discard(messageId);
      settle(await api.removeMessage(messageId));
    },
    async toggleReaction(messageId, emoji) {
      const message = await findMessage(messageId);
      const { conversationId } = message;
      const mine = (await readReactions(message)).filter((reaction) => reaction.userId === userId && reaction.emoji === emoji);
      const on = mine.length === 0;
      const overlay = pendingReactions.get(messageId) ?? new Map<string, boolean>();
      // A second tap before the first is confirmed.
      if (overlay.has(emoji)) return;
      pendingReactions.set(messageId, overlay.set(emoji, on));
      void publishThread(conversationId);
      try {
        const reply = on
          ? await underEpoch(conversationId, (epoch, key) =>
              api.addReaction(messageId, reactionId(key, emoji, { messageId, userId }), {
                epoch,
                ciphertext: encryptReaction(key, emoji, { messageId, userId }, random),
              }),
            )
          : await api.removeReaction(messageId, mine[0].id);
        settle(reply);
      } finally {
        overlay.delete(emoji);
        if (!overlay.size) pendingReactions.delete(messageId);
        void publishThread(conversationId);
      }
    },
    setActiveChat(id) {
      if (activeChat && activeChat !== id) typingSender.set(activeChat, false);
      activeChat = id;
      if (!id) {
        isAtNewest = true;
        return;
      }
      deps.clearNotice(id);
      markSeen();
      void watch();
    },
    setAtNewest(atNewest) {
      isAtNewest = atNewest;
      markSeen();
    },
    typing: (id, on) => typingSender.set(id, on),
    async searchGifs(query) {
      try {
        return await api.gifs(query);
      } catch (error) {
        if (statusOf(error) === 404) return null;
        throw error;
      }
    },
  };

  // -------------------------------------------------------------------------
  // Calls
  // -------------------------------------------------------------------------

  async function step(callId: string, name: 'join' | 'leave' | 'decline'): Promise<CallSummary> {
    const call = await api.callStep(callId, name, await deps.deviceId());
    setCall(call);
    return call;
  }

  const subscribe = <T,>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const callBridge: EngineCallBridge = {
    deviceId: deps.deviceId,
    onEvent: (listener) => subscribe(callListeners, listener),
    onSignal: (listener) => subscribe(signalListeners, listener),
    onConnection: (listener) => subscribe(connectionListeners, listener),
    sendSignal(to, signal: CallSignal) {
      const run = outgoing.then(async () => {
        const fromDeviceId = await deps.deviceId();
        const pass = await passFor(to.conversationId);
        const { epoch, key } = await epochSource(to.conversationId).current();
        const data = encryptCallSignal(
          key,
          signal,
          { conversationId: to.conversationId, epoch, callId: to.callId, fromUserId: userId, fromDeviceId, toUserId: to.userId },
          random,
        );
        const sent = socket.send({ t: 'signal', pass, callId: to.callId, epoch, toUserId: to.userId, toDeviceId: to.deviceId, data });
        if (!sent) throw new Error('Not connected');
      });
      outgoing = run.catch(() => {});
      return run;
    },
    async startCall(conversationId, video) {
      // Makes sure a key exists before anyone's phone rings.
      await underEpoch(conversationId, async () => undefined);
      const call = await api.startCall({ id: createId(random), conversationId, deviceId: await deps.deviceId(), video });
      activeCalls.add(call.id);
      setCall(call);
      return call;
    },
    async joinCall(callId) {
      const wasIn = activeCalls.has(callId);
      // The socket carries the call's signals, so it opens even in the background.
      activeCalls.add(callId);
      syncSocket();
      try {
        return await step(callId, 'join');
      } catch (error) {
        // Someone in the call who asks again stays in it, unless the server says it is over.
        if (!wasIn || [403, 404, 409, 410].includes(statusOf(error) ?? 0)) activeCalls.delete(callId);
        syncSocket();
        throw error;
      }
    },
    async stillHere(callId) {
      try {
        await api.callHere(callId, await deps.deviceId());
        return 'here';
      } catch (error) {
        const { code } = error as { code?: unknown };
        const place = statusOf(error) === 404 || code === 'call_ended' ? 'ended' : code === 'call_moved' ? 'moved' : null;
        // Anything else says nothing about the call.
        if (!place) throw error;
        activeCalls.delete(callId);
        syncSocket();
        return place;
      }
    },
    async leaveCall(callId) {
      activeCalls.delete(callId);
      try {
        await step(callId, 'leave');
      } finally {
        syncSocket();
      }
    },
    async declineCall(callId) {
      activeCalls.delete(callId);
      await step(callId, 'decline');
    },
    async iceServers() {
      // A new address each time: it is lent only to someone in a call, which an older one was not.
      const { iceUrl } = await api.live(await deps.deviceId());
      const reply = (await deps.getJson(iceUrl)) as { iceServers?: Awaited<ReturnType<SocialCallBridge['iceServers']>> } | null;
      return reply?.iceServers ?? [];
    },
  };

  return {
    actions,
    callBridge,
    on: emitter.on,

    status: () => status,
    deviceBox: (account: string, id: string, key: string) =>
      userId === account && isReady() && identity ? sealDeviceSeed(identity.seed, key, id, userId, random) : undefined,
    chats: () => chats,
    chatsLoading: () => chatsLoading,
    /** Only when there is nothing to show instead. */
    chatsError: () => (chats.length ? null : chatsError),
    people: () => people,
    peopleLoading: () => peopleLoading,
    links: () => linkViews,
    unsavedCode: () => unsavedCode,
    thread: (conversationId: string): ThreadState => threads.get(conversationId)?.state ?? EMPTY_THREAD,
    openThread,
    draft: (conversationId: string) => drafts[conversationId] ?? '',
    setDraft,

    /** Reads what the phone holds, then asks the server where the account stands. */
    async start(): Promise<void> {
      const stored = await store.load();
      if (!alive) return;
      const parse = <T,>(value: string | undefined): T | null => (value ? (JSON.parse(value) as T) : null);
      stored.conversations.forEach((row) => rows.set(row.conversation.id, row));
      keyring.restore(stored.people);
      outbox.restore(
        stored.outgoing.flatMap((row) => {
          const item = sealer.open(row.sealed) as OutgoingItem<OutgoingBody> | null;
          return item && item.id === row.id ? [item] : [];
        }),
      );
      baselined = stored.meta.baseline !== undefined;
      me = parse<SocialMe>(stored.meta.me);
      drafts = parse<Record<string, string>>(stored.meta.drafts) ?? {};
      hidden = parse<Record<string, number>>(stored.meta.hidden) ?? {};
      const friends = parse<FriendsList>(stored.meta.friends);
      if (friends) {
        people = friends;
        peopleLoading = false;
      }
      // Files of messages that were sent or discarded as the app closed.
      const unsent = outbox.ids();
      await media.tidy(unsent.flatMap((id) => (outbox.get(id)?.body.media ?? []).map((_, index) => `${id}-${index}`))).catch(() => {});
      keep((async () => {
        for (const id of unsent) await prepareItem(id).catch(() => {});
      })());
      const seed = await deps.seed.read();
      if (!alive) return;
      identity = seed ? identityFromSeed(seed) : null;
      isLoaded = true;
      if (identity && me?.profile && me.profile.publicKey === identity.publicKey) {
        // Open at once from what is here; the server's answer follows.
        if (rows.size) chatsLoading = false;
        setStatus({ state: 'ready', me: me.profile });
        void publishChats();
        begin();
      }
      await refreshMe().catch(() => {});
    },

    setForeground(next: boolean) {
      if (foreground === next) return;
      foreground = next;
      if (!isLoaded) return;
      // Another device may have started over since.
      if (next && (status.state !== 'ready' || now() - checkedMeAt > RECHECK_ME_MS)) keep(refreshMe());
      if (isReady()) begin();
      if (next) {
        markSeen();
        void outbox.kick();
      } else {
        cancelPoll?.();
        cancelPoll = null;
        // Timers stop with the screen, so nothing may wait for one.
        saveDrafts();
        keep(receipts.flush());
      }
    },

    /** One look at the server without a socket, for the background. */
    async check(): Promise<void> {
      if (!isReady()) return;
      await refreshAll();
      await receipts.flush();
      await outbox.kick();
    },

    refresh: () => (isReady() ? refreshAll() : refreshMe()),
    refreshPeople: async () => {
      if (isReady()) await refreshPeople();
    },
    compare: (range: Parameters<SocialApi['compare']>[0], conversationId?: string) => api.compare(range, deps.today(), conversationId),
    refreshLinks,

    async mediaUri(item: ChatMedia): Promise<string> {
      if (item.link) return item.link;
      if (item.localUri) return item.localUri;
      const unsent = outgoingMedia(item.id);
      if (unsent) return unsent.prepared ? media.reopen(unsent.prepared) : unsent.attachment.uri;
      const owner = mediaOwners.get(item.id);
      if (!owner) throw new Error('This file is no longer available.');
      const uri = await media.open(item, owner, async () => (await api.media(item.id)).url);
      if (!mediaOwners.has(item.id)) {
        // Deleted while it was on its way.
        await media.forget({ message: owner.message });
        throw new Error('This file is no longer available.');
      }
      localFiles.set(item.id, uri);
      return uri;
    },
    /** What `mediaUri` already answered, for the first frame. */
    knownUri: (item: ChatMedia): string | null => item.link ?? item.localUri ?? localFiles.get(item.id) ?? null,
    /** The system may clear the cache under the app; this fetches the file again. */
    async reloadMedia(item: ChatMedia): Promise<string> {
      localFiles.delete(item.id);
      return this.mediaUri({ ...item, localUri: undefined });
    },

    /** What a call push is about: the chat's name, and whether this phone should still ring. */
    async describeCall(conversationId: string, callId: string): Promise<{ title: string; video: boolean; ringing: boolean }> {
      await refreshConversation(conversationId);
      const row = rows.get(conversationId);
      const chat = row ? await chatView(row) : null;
      const call = chat?.call?.id === callId ? chat.call : null;
      const isMine = !!call && (call.startedBy === userId || call.participants.some((person) => person.userId === userId));
      return {
        title: chat?.title ?? '',
        video: call?.video ?? false,
        // A group call someone already answered keeps ringing for the others.
        ringing: !!call && !isMine && (call.status === 'ringing' || now() - Date.parse(call.startedAt) < RING_MS),
      };
    },

    stop() {
      saveDrafts();
      alive = false;
      socket.stop();
      outbox.stop();
      receipts.stop();
      typing.reset();
      cancelPoll?.();
      cancelRewatch?.();
      cancelRetryMe?.();
      bodies.clear();
      identity = null;
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
