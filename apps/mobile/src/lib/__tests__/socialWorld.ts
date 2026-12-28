/** A server and phones in memory, with a clock the test moves. The encryption is the real one. */
import './socialImports.ts';

import { randomBytes } from 'node:crypto';

import type { CallSummary, Conversation, EpochInput, Identity, KeyEnvelope, LiveServerEvent, SocialMessage, SystemEvent } from '@progress-graph/core';

import type { SocialApi } from '../social/api.ts';
import type { Engine, EngineDeps, MediaOwner, PreparedMedia } from '../social/engine.ts';
import type { CachedFile } from '../social/mediaPlan.ts';
import type { MessageNotice } from '../social/notice.ts';
import type { SocketLike } from '../social/socket.ts';
import type { SocialStore, StoredConversation, StoredOutgoing, StoredPerson } from '../social/store.ts';

const { createConversationKey, encryptMessage, sealConversationKey } = await import('@progress-graph/core');
const { createEngine } = await import('../social/engine.ts');
const { isOwnedBy } = await import('../social/mediaPlan.ts');

export const random = (length: number) => new Uint8Array(randomBytes(length));

export class Refusal extends Error {
  status: number;
  code?: string;
  constructor(status: number, code?: string) {
    super(code ?? `HTTP ${status}`);
    this.status = status;
    this.code = code;
  }
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export function createClock() {
  let now = Date.parse('2026-12-25T08:00:00Z');
  let timers: Array<{ at: number; task: () => void }> = [];
  /** Lets every promise that can move, move. */
  const settle = async () => {
    for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    now: () => now,
    schedule(delayMs: number, task: () => void) {
      const timer = { at: now + delayMs, task };
      timers.push(timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    },
    settle,
    async pass(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((timer) => timer !== due);
        now = Math.max(now, due.at);
        due.task();
        await settle();
      }
      now = end;
    },
  };
}

export type Clock = ReturnType<typeof createClock>;

// ---------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------

interface Account {
  id: string;
  name: string;
  publicKey: string | null;
  keyVersion: number;
  recovery: string | null;
}

interface Room {
  id: string;
  kind: 'dm' | 'group';
  epoch: number;
  needsRotation: boolean;
  titleCiphertext: string | null;
  titleEpoch: number | null;
  rev: number;
  members: Map<string, { deliveredSeq: number; seenSeq: number; joinedSeq: number; firstEpoch: number; role: 'admin' | 'member'; muted: boolean; hiddenSeq?: number }>;
  messages: SocialMessage[];
  keys: Array<KeyEnvelope & { userId: string }>;
  call: CallSummary | null;
}

export function createServer(clock: Clock) {
  const accounts = new Map<string, Account>();
  const rooms = new Map<string, Room>();
  const sockets = new Map<string, Set<SocketLike>>();
  const requests: string[] = [];
  /** How many chats or keys one page holds. */
  let pageSize = Infinity;
  let tickets = 0;
  /** Runs before each request; throws to refuse it. */
  let intercept: (name: string, userId: string) => void = () => {};
  /** Runs after each request; throws to lose the reply. */
  let lose: (name: string, userId: string) => void = () => {};

  const person = (id: string) => {
    const account = accounts.get(id)!;
    return { id, username: id, name: account.name, avatarUrl: null, bio: null, publicKey: account.publicKey, keyVersion: account.keyVersion };
  };

  const roomFor = (id: string, userId: string) => {
    const room = rooms.get(id);
    if (!room?.members.has(userId)) throw new Refusal(404);
    return room;
  };

  function view(room: Room, userId: string): Conversation {
    const me = room.members.get(userId)!;
    const visible = room.messages.filter((message) => message.seq > me.joinedSeq);
    return copy({
      id: room.id,
      kind: room.kind,
      titleCiphertext: room.titleCiphertext,
      titleEpoch: room.titleEpoch,
      epoch: room.epoch,
      needsRotation: room.needsRotation,
      lastSeq: room.messages.length,
      rev: room.rev,
      members: [...room.members].map(([id, member]) => ({
        person: person(id),
        role: member.role,
        deliveredSeq: member.deliveredSeq,
        seenSeq: member.seenSeq,
        compare: false,
      })),
      lastMessage: visible.at(-1) ?? null,
      unread: visible.filter((message) => message.seq > me.seenSeq && message.senderId !== userId && !message.system && !message.deletedAt).length,
      muted: me.muted,
      call: room.call,
      updatedAt: visible.at(-1)?.createdAt ?? new Date(clock.now()).toISOString(),
    });
  }

  function emit(userIds: Iterable<string>, event: LiveServerEvent) {
    for (const id of userIds) {
      sockets.get(id)?.forEach((socket) => queueMicrotask(() => socket.onmessage?.({ data: JSON.stringify(event) })));
    }
  }

  function publish(room: Room, message: SocialMessage) {
    const to = [...room.members].filter(([, member]) => member.joinedSeq < message.seq).map(([id]) => id);
    emit(to, { t: 'message', message: copy(message), rev: message.rev });
  }

  function write(room: Room, message: Pick<SocialMessage, 'id' | 'senderId' | 'epoch' | 'ciphertext' | 'system'>) {
    const row: SocialMessage = {
      ...message,
      conversationId: room.id,
      seq: room.messages.length + 1,
      rev: ++room.rev,
      createdAt: new Date(clock.now()).toISOString(),
      editedAt: null,
      deletedAt: null,
      reactions: [],
    };
    room.messages.push(row);
    publish(room, row);
    return row;
  }

  const system = (room: Room, senderId: string, event: SystemEvent) =>
    write(room, { id: `system-${room.id}-${room.rev}`, senderId, epoch: room.epoch, ciphertext: null, system: event });

  function assertSealed(memberIds: string[], keys: EpochInput) {
    const sealed = new Map(keys.envelopes.map((envelope) => [envelope.userId, envelope.recipientPublicKey]));
    if (sealed.size !== memberIds.length || memberIds.some((id) => sealed.get(id) !== accounts.get(id)?.publicKey)) {
      throw new Refusal(409, 'stale_epoch');
    }
  }

  function storeKeys(room: Room, senderId: string, keys: EpochInput) {
    for (const { userId, recipientPublicKey, sealed } of keys.envelopes) {
      const senderPublicKey = accounts.get(senderId)!.publicKey!;
      room.keys.push({ userId, epoch: keys.epoch, senderId, senderPublicKey, recipientPublicKey, sealed });
    }
    room.epoch = keys.epoch;
    room.needsRotation = false;
    room.titleCiphertext = keys.titleCiphertext;
    room.titleEpoch = keys.titleCiphertext ? keys.epoch : null;
  }

  function change(messageId: string, userId: string, edit: (message: SocialMessage, room: Room) => void) {
    for (const room of rooms.values()) {
      const message = room.messages.find((candidate) => candidate.id === messageId);
      if (!message || !room.members.has(userId)) continue;
      edit(message, room);
      message.rev = ++room.rev;
      publish(room, message);
      return { message: copy(message) };
    }
    throw new Refusal(404);
  }

  function assertCurrent(room: Room, epoch: number) {
    if (room.epoch !== epoch) throw new Refusal(409, 'stale_epoch');
  }

  const moveKeys = (room: Room, userId: string, memberIds: string[], keys: EpochInput) => {
    if (keys.epoch !== room.epoch + 1) throw new Refusal(409, 'stale_epoch');
    assertSealed(memberIds, keys);
    storeKeys(room, userId, keys);
  };

  function routes(userId: string): Partial<SocialApi> {
    const account = () => accounts.get(userId)!;
    return {
      me: async () => ({
        profile: account().keyVersion || account().name ? { ...person(userId), readReceipts: true, showOnline: true } : null,
        suggested: { name: account().name, username: userId, avatarUrl: null },
        hasRecovery: account().recovery !== null,
        badge: 0,
      }),
      saveMe: async (body) => {
        if (body.name) account().name = body.name;
      },
      saveKey: async ({ publicKey, recovery, replacesVersion }) => {
        const mine = account();
        if (mine.keyVersion !== replacesVersion) throw new Refusal(409);
        if (mine.publicKey !== publicKey) mine.keyVersion++;
        Object.assign(mine, { publicKey, recovery });
        emit(accounts.keys(), { t: 'people' });
        for (const room of rooms.values()) {
          if (!room.members.has(userId)) continue;
          room.needsRotation = true;
          emit(room.members.keys(), { t: 'conversation', conversationId: room.id });
        }
      },
      recovery: async () => ({ recovery: account().recovery, publicKey: account().publicKey!, version: account().keyVersion }),
      friends: async () => ({ friends: [...accounts.keys()].filter((id) => id !== userId).map(person), incoming: [], outgoing: [] }),
      conversations: async (before) => {
        const mine = [...rooms.values()].filter((room) => room.messages.length > (room.members.get(userId)?.hiddenSeq ?? -1) && room.members.has(userId));
        const from = before === undefined ? 0 : mine.findIndex((room) => room.id === before) + 1;
        const page = mine.slice(from, from + pageSize);
        const hasMore = mine.length > from + pageSize;
        return { conversations: page.map((room) => view(room, userId)), hasMore, next: hasMore ? page.at(-1)!.id : null };
      },
      conversation: async (id) => view(roomFor(id, userId), userId),
      createConversation: async ({ id, kind, memberIds, keys }) => {
        const held = [...rooms.values()].find((room) => room.kind === 'dm' && kind === 'dm' && room.members.has(userId) && room.members.has(memberIds[0]));
        if (held) {
          delete held.members.get(userId)!.hiddenSeq;
          return view(held, userId);
        }
        const everyone = [userId, ...memberIds];
        assertSealed(everyone, keys);
        const room: Room = {
          id, kind, epoch: 1, needsRotation: false, titleCiphertext: null, titleEpoch: null, rev: 0, messages: [], keys: [], call: null,
          members: new Map(everyone.map((memberId) => [
            memberId,
            { deliveredSeq: 0, seenSeq: 0, joinedSeq: 0, firstEpoch: 1, role: memberId === userId ? 'admin' : 'member', muted: false },
          ])),
        };
        rooms.set(id, room);
        storeKeys(room, userId, keys);
        if (kind === 'group') system(room, userId, { type: 'created' });
        return view(room, userId);
      },
      updateConversation: async (id, { muted }) => {
        if (muted !== undefined) roomFor(id, userId).members.get(userId)!.muted = muted;
      },
      keys: async (id, before = Infinity) => {
        const room = roomFor(id, userId);
        const { firstEpoch } = room.members.get(userId)!;
        const found = room.keys
          .filter((key) => key.userId === userId && key.epoch >= firstEpoch && key.epoch < before)
          .sort((a, b) => b.epoch - a.epoch);
        return copy({ keys: found.slice(0, pageSize).reverse(), hasMore: found.length > pageSize });
      },
      moveEpoch: async (id, keys) => {
        const room = roomFor(id, userId);
        moveKeys(room, userId, [...room.members.keys()], keys);
        emit(room.members.keys(), { t: 'conversation', conversationId: id });
      },
      addMembers: async (id, { userIds, keys }) => {
        const room = roomFor(id, userId);
        moveKeys(room, userId, [...room.members.keys(), ...userIds], keys);
        for (const added of userIds) {
          const from = room.messages.length;
          room.members.set(added, { deliveredSeq: from, seenSeq: from, joinedSeq: from, firstEpoch: keys.epoch, role: 'member', muted: false });
        }
        system(room, userId, { type: 'joined', userIds });
        emit(room.members.keys(), { t: 'conversation', conversationId: id });
      },
      removeMember: async (id, memberId, keys) => {
        const room = roomFor(id, userId);
        moveKeys(room, userId, [...room.members.keys()].filter((member) => member !== memberId), keys);
        room.members.delete(memberId);
        system(room, userId, { type: 'removed', userId: memberId });
        emit([...room.members.keys(), memberId], { t: 'conversation', conversationId: id });
      },
      messages: async (id, { before, sinceRev, limit = 40 }) => {
        const room = roomFor(id, userId);
        const { joinedSeq } = room.members.get(userId)!;
        const visible = room.messages.filter((message) => message.seq > joinedSeq);
        const found = sinceRev === undefined
          ? visible.filter((message) => message.seq < (before ?? Infinity)).sort((a, b) => b.seq - a.seq)
          : visible.filter((message) => message.rev > sinceRev).sort((a, b) => a.rev - b.rev);
        return copy({ messages: found.slice(0, limit), hasMore: found.length > limit, rev: room.rev });
      },
      sendMessage: async (id, input) => {
        const room = roomFor(id, userId);
        const sent = room.messages.find((message) => message.id === input.id);
        if (sent) return copy(sent);
        assertCurrent(room, input.epoch);
        if (room.needsRotation) throw new Refusal(409, 'needs_rotation');
        return copy(write(room, { id: input.id, senderId: userId, epoch: input.epoch, ciphertext: input.ciphertext, system: null }));
      },
      editMessage: async (id, { epoch, ciphertext }) =>
        change(id, userId, (message, room) => {
          assertCurrent(room, epoch);
          Object.assign(message, { epoch, ciphertext, editedAt: new Date(clock.now()).toISOString() });
        }),
      removeMessage: async (id) =>
        change(id, userId, (message) => {
          Object.assign(message, { ciphertext: null, reactions: [], deletedAt: new Date(clock.now()).toISOString() });
        }),
      addReaction: async (id, reactionId, { epoch, ciphertext }) =>
        change(id, userId, (message, room) => {
          assertCurrent(room, epoch);
          message.reactions.push({ id: reactionId, userId, epoch, ciphertext });
        }),
      removeReaction: async (id, reactionId) =>
        change(id, userId, (message) => {
          message.reactions = message.reactions.filter((reaction) => reaction.id !== reactionId);
        }),
      receipts: async (receipts) => {
        for (const { conversationId, deliveredSeq = 0, seenSeq = 0 } of receipts) {
          const room = rooms.get(conversationId);
          const mine = room?.members.get(userId);
          if (!room || !mine) continue;
          mine.deliveredSeq = Math.max(mine.deliveredSeq, deliveredSeq, seenSeq);
          mine.seenSeq = Math.max(mine.seenSeq, seenSeq);
          emit(room.members.keys(), { t: 'receipt', conversationId, userId, deliveredSeq: mine.deliveredSeq, seenSeq: mine.seenSeq });
        }
      },
      startMedia: async () => {
        const id = `media-${requests.length}`;
        return { id, uploadUrl: `https://files.test/${id}` };
      },
      media: async (id) => ({ url: `https://files.test/${id}`, expiresAt: new Date(clock.now() + 3_600_000).toISOString() }),
      pass: async (id) => ({ pass: `${userId}:${id}`, expiresAt: new Date(clock.now() + 3_600_000).toISOString() }),
      live: async () => ({ url: `wss://live.test/${userId}`, iceUrl: `https://live.test/ice/${++tickets}` }),
      gifPage: async (url) => (url.includes('gone') ? null : 'https://media.tenor.com/HL_OJkbU77UAAAAC/hello.gif'),
      gifSize: async (url) => (url.includes('huge') ? 9_000_000 : url.includes('blocked') ? null : 40_000),
      leaveConversation: async (id) => {
        const room = roomFor(id, userId);
        if (room.kind === 'dm') room.members.get(userId)!.hiddenSeq = room.messages.length;
        else room.members.delete(userId);
        emit([userId], { t: 'conversation', conversationId: id });
      },
      startCall: async ({ id, conversationId, deviceId, video }) => {
        const room = roomFor(conversationId, userId);
        room.call = { id, conversationId, startedBy: userId, video, status: 'ringing', startedAt: new Date(clock.now()).toISOString(), answeredAt: null, participants: [{ userId, deviceId }] };
        emit(room.members.keys(), { t: 'call', call: copy(room.call) });
        return copy(room.call);
      },
      callStep: async (id, step, deviceId) => {
        const room = [...rooms.values()].find(({ call }) => call?.id === id);
        if (!room?.call) throw new Refusal(404);
        const others = room.call.participants.filter((person) => person.userId !== userId);
        room.call.participants = step === 'join' ? [...others, { userId, deviceId }] : others;
        if (step === 'join') room.call.status = 'active';
        return copy(room.call);
      },
      callHere: async (id, deviceId) => {
        const call = [...rooms.values()].find((room) => room.call?.id === id)?.call;
        const place = call?.participants.find((person) => person.userId === userId);
        if (!place) throw new Refusal(409, 'call_ended');
        if (place.deviceId !== deviceId) throw new Refusal(409, 'call_moved');
      },
      links: async () => [],
    };
  }

  function apiFor(userId: string): SocialApi {
    const all = routes(userId) as Record<string, (...args: unknown[]) => Promise<unknown>>;
    return new Proxy({} as SocialApi, {
      get: (_target, name: string) => async (...args: unknown[]) => {
        requests.push(`${userId} ${name}`);
        intercept(name, userId);
        const route = all[name];
        if (!route) throw new Refusal(404);
        const reply = await route(...args);
        lose(name, userId);
        return reply;
      },
    });
  }

  return {
    rooms,
    requests,
    apiFor,
    emit,
    addAccount: (id: string, name: string, publicKey: string | null = null) =>
      accounts.set(id, { id, name, publicKey, keyVersion: publicKey ? 1 : 0, recovery: null }),
    account: (id: string) => accounts.get(id)!,
    pageBy(size: number) {
      pageSize = size;
    },
    /** What only a dishonest server does: makes the next epoch's key itself, "from" anyone. */
    forgeEpoch(roomId: string, senderId: string, by: Identity, epoch: number): Uint8Array {
      const room = rooms.get(roomId)!;
      const key = createConversationKey(random);
      for (const userId of room.members.keys()) {
        const place = { conversationId: roomId, epoch, senderId, senderPublicKey: by.publicKey, recipientId: userId, recipientPublicKey: accounts.get(userId)!.publicKey! };
        room.keys.push({ ...place, userId, sealed: sealConversationKey(key, by.privateKey, place, random) });
      }
      room.epoch = epoch;
      emit(room.members.keys(), { t: 'conversation', conversationId: roomId });
      return key;
    },
    /** A message nobody wrote. */
    forgeMessage(roomId: string, senderId: string, key: Uint8Array, epoch: number, text: string) {
      const id = `forged-${rooms.get(roomId)!.messages.length}`;
      const place = { conversationId: roomId, epoch, senderId, messageId: id };
      write(rooms.get(roomId)!, { id, senderId, epoch, ciphertext: encryptMessage(key, { v: 1, text }, place, random), system: null });
    },
    /** Everything the server ever stored, as text. */
    dump: () => JSON.stringify([...rooms.values()].map((room) => ({ ...room, members: [...room.members] }))),
    beforeEach(check: typeof intercept) {
      intercept = check;
    },
    afterEach(check: typeof lose) {
      lose = check;
    },
    isConnected: (userId: string) => (sockets.get(userId)?.size ?? 0) > 0,
    online() {
      intercept = () => {};
      lose = () => {};
    },
    offline() {
      intercept = () => {
        throw new Refusal(0);
      };
      this.dropSockets();
    },
    dropSockets() {
      const all = [...sockets.values()].flatMap((set) => [...set]);
      sockets.clear();
      all.forEach((socket) => (socket.onclose as (() => void) | null)?.());
    },
    openSocket(url: string): SocketLike {
      const userId = url.split('/').at(-1)!;
      const socket: SocketLike = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send(data) {
          if (data === 'ping') return void queueMicrotask(() => socket.onmessage?.({ data: 'pong' }));
          const event = JSON.parse(data) as { t: string; pass: string; callId: string; epoch: number; toUserId: string; data: string };
          if (event.t !== 'signal') return;
          const [fromUserId, conversationId] = event.pass.split(':');
          const { callId, epoch, toUserId } = event;
          emit([toUserId], { t: 'signal', conversationId, callId, epoch, fromUserId, fromDeviceId: `device-${fromUserId}`, data: event.data });
        },
        close: () => void sockets.get(userId)?.delete(socket),
      };
      queueMicrotask(() => {
        try {
          intercept('socket', userId);
        } catch {
          (socket.onclose as (() => void) | null)?.();
          return;
        }
        const set = sockets.get(userId) ?? new Set();
        sockets.set(userId, set.add(socket));
        (socket.onopen as (() => void) | null)?.();
      });
      return socket;
    },
  };
}

export type Server = ReturnType<typeof createServer>;

// ---------------------------------------------------------------------------
// A phone
// ---------------------------------------------------------------------------

export function createMemoryStore() {
  const meta = new Map<string, string>();
  const conversations = new Map<string, StoredConversation>();
  const people = new Map<string, StoredPerson>();
  const messages = new Map<string, SocialMessage>();
  const keys = new Map<string, string>();
  const outgoing = new Map<string, StoredOutgoing>();
  const files = new Map<string, CachedFile>();
  const store: SocialStore = {
    load: async () => copy({
      meta: Object.fromEntries(meta),
      conversations: [...conversations.values()],
      people: [...people.values()],
      outgoing: [...outgoing.values()].sort((a, b) => a.position - b.position),
    }),
    setMeta: async (key, value) => void meta.set(key, value),
    putConversation: async (row) => void conversations.set(row.conversation.id, copy(row)),
    async removeConversation(id) {
      conversations.delete(id);
      messages.forEach((message) => message.conversationId === id && messages.delete(message.id));
      outgoing.forEach((row) => row.conversationId === id && outgoing.delete(row.id));
      [...keys.keys()].forEach((key) => key.startsWith(`${id}:`) && keys.delete(key));
    },
    putPeople: async (rows) => rows.forEach((row) => people.set(row.person.id, copy(row))),
    async putMessages(conversationId, rows, reset) {
      if (reset) messages.forEach((message) => message.conversationId === conversationId && messages.delete(message.id));
      for (const row of rows) if (row.rev >= (messages.get(row.id)?.rev ?? 0)) messages.set(row.id, copy(row));
    },
    messages: async (conversationId, before, limit) =>
      copy([...messages.values()]
        .filter((message) => message.conversationId === conversationId && message.seq < (before ?? Infinity))
        .sort((a, b) => b.seq - a.seq)
        .slice(0, limit)),
    message: async (id) => copy(messages.get(id) ?? null),
    putKey: async (id, epoch, sealed) => void keys.set(`${id}:${epoch}`, sealed),
    key: async (id, epoch) => keys.get(`${id}:${epoch}`) ?? null,
    putOutgoing: async (row) => void outgoing.set(row.id, copy(row)),
    removeOutgoing: async (id) => void outgoing.delete(id),
    files: async () => [...files.values()],
    putFile: async (file) => void files.set(file.id, file),
    removeFiles: async (ids) => ids.forEach((id) => files.delete(id)),
  };
  return { store, dump: () => JSON.stringify([[...meta], [...conversations], [...messages], [...keys], [...outgoing]]) };
}

export interface Phone {
  engine: Engine;
  notices: MessageNotice[];
  uploads: string[];
  /** Addresses read outside the API. */
  fetched: string[];
  /** Chats whose notification was taken away. */
  cleared: string[];
  store: ReturnType<typeof createMemoryStore>;
  seed: { value: Uint8Array | null };
  code: { value: string | null };
  /** Files on the phone, readable or sealed. */
  disk: Set<string>;
  /** The same phone after the app was closed and opened. */
  restart(): Promise<Phone>;
}

export async function createPhone(
  world: { server: Server; clock: Clock },
  userId: string,
  kept: { store: ReturnType<typeof createMemoryStore>; seed: { value: Uint8Array | null }; code: { value: string | null }; disk: Set<string>; owners: Map<string, MediaOwner>; storeKey: Uint8Array } = {
    store: createMemoryStore(),
    seed: { value: null },
    code: { value: null },
    disk: new Set(),
    owners: new Map(),
    storeKey: random(32),
  },
): Promise<Phone> {
  const { server, clock } = world;
  const notices: MessageNotice[] = [];
  const uploads: string[] = [];
  const fetched: string[] = [];
  const cleared: string[] = [];
  const { disk } = kept;
  const prepared = (kind: PreparedMedia['ref']['kind'], name: string): PreparedMedia => ({
    file: `${name}.sealed`,
    sealedBytes: 1_000,
    plain: `${name}.webp`,
    ref: { kind, key: 'A'.repeat(43), mime: 'image/webp', bytes: 959, width: 10, height: 10 },
  });
  const deps: EngineDeps = {
    userId,
    api: server.apiFor(userId),
    store: kept.store.store,
    storeKey: kept.storeKey,
    seed: {
      read: async () => kept.seed.value,
      write: async (value) => void (kept.seed.value = value),
      clear: async () => void (kept.seed.value = null),
    },
    code: {
      read: async () => kept.code.value,
      write: async (value) => void (kept.code.value = value),
      clear: async () => void (kept.code.value = null),
    },
    deviceId: async () => `device-${userId}`,
    media: {
      check: async () => {},
      async hold(attachment, name) {
        const uri = `held/${name}`;
        disk.add(uri);
        return { ...attachment, uri };
      },
      async prepare(attachment, name) {
        // Long enough to be discarded meanwhile.
        for (let i = 0; i < 50; i++) await null;
        if (!disk.has(attachment.uri)) throw new Error('This file is no longer on the phone.');
        const made = prepared(attachment.kind, name);
        disk.add(made.file).add(made.plain);
        return made;
      },
      async reopen({ plain }) {
        disk.add(plain);
        return plain;
      },
      async tidy(names) {
        for (const file of disk) if (!file.startsWith('cache/') && !names.some((name) => file.includes(name))) disk.delete(file);
      },
      exists: async (file) => disk.has(file),
      upload: async (url) => void uploads.push(url),
      avatar: async () => ({ file: 'avatar', mime: 'image/webp', bytes: 1 }),
      async adopt(id, _prepared, owner) {
        kept.owners.set(id, owner);
        disk.add(`cache/${id}`);
        return `cache/${id}`;
      },
      async open(item, owner, address) {
        kept.owners.set(item.id, owner);
        disk.add(`cache/${item.id}`);
        return `opened:${item.id}:${await address()}`;
      },
      async forget(owner) {
        const ids = [...kept.owners].filter(([, held]) => isOwnedBy(held, owner)).map(([id]) => id);
        ids.forEach((id) => kept.owners.delete(id) && disk.delete(`cache/${id}`));
        return ids;
      },
      discard: async (files) => files.forEach((file) => disk.delete(file)),
    },
    random,
    now: clock.now,
    schedule: clock.schedule,
    yieldNow: async () => {},
    openSocket: server.openSocket,
    getJson: async (url) => {
      fetched.push(url);
      return { iceServers: [{ urls: ['turn:relay.test'] }] };
    },
    notify: async (notice) => void notices.push(notice),
    clearNotice: (id) => void cleared.push(id),
    today: () => '2026-12-25',
  };
  const engine = createEngine(deps);
  engine.setForeground(true);
  await engine.start();
  await clock.pass(100);
  return {
    engine,
    notices,
    uploads,
    fetched,
    cleared,
    store: kept.store,
    seed: kept.seed,
    code: kept.code,
    disk,
    restart() {
      engine.stop();
      return createPhone(world, userId, kept);
    },
  };
}

/** Accounts that are friends with each other, each set up on one phone. */
export async function createWorld<Id extends string>(...ids: Id[]) {
  const clock = createClock();
  const server = createServer(clock);
  ids.forEach((id) => server.addAccount(id, id[0].toUpperCase() + id.slice(1)));
  const world = { clock, server };
  const phones = {} as Record<Id, Phone>;
  for (const id of ids) {
    phones[id] = await createPhone(world, id);
    await phones[id].engine.actions.createProfile({ username: id, name: id[0].toUpperCase() + id.slice(1) });
  }
  for (const id of ids) await phones[id].engine.refresh();
  await clock.pass(5_000);
  return { ...world, phones };
}
