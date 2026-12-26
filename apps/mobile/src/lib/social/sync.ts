/**
 * How pages and live events merge into what this phone holds. Each conversation keeps one unbroken
 * run of messages, from `oldestSeq` to the newest, that is correct up to `syncedRev`. Every rule
 * here is safe to apply twice and in any order: the higher `rev` of a message wins.
 */
import type { Conversation, MessagePage, SocialMessage } from '@progress-graph/core';

export interface SyncWindow {
  /** Every change up to this rev is applied to the held run. Null until the first page. */
  syncedRev: number | null;
  /** Lowest seq of the held run; 0 once the start of the conversation is held. */
  oldestSeq: number;
}

export const EMPTY_WINDOW: SyncWindow = { syncedRev: null, oldestSeq: 0 };

/** Changes behind which starting over from the newest page is cheaper than replaying them. */
export const RESET_AFTER_REVS = 400;

export interface Applied {
  window: SyncWindow;
  /** Messages to write; the rest are outside the held run and arrive with an older page. */
  keep: SocialMessage[];
}

/** The newest page, which replaces whatever was held. */
export function applyLatest(page: MessagePage): Applied {
  const oldest = Math.min(...page.messages.map((message) => message.seq));
  return {
    window: { syncedRev: page.rev, oldestSeq: page.hasMore && page.messages.length ? oldest : 0 },
    keep: page.messages,
  };
}

/** The page just below the held run. */
export function applyOlder(window: SyncWindow, page: MessagePage): Applied {
  const oldest = Math.min(window.oldestSeq, ...page.messages.map((message) => message.seq));
  return { window: { ...window, oldestSeq: page.hasMore && page.messages.length ? oldest : 0 }, keep: page.messages };
}

/** Changes after `syncedRev`, oldest change first. While more remain, only the ones read count as applied. */
export function applyChanges(window: SyncWindow, page: MessagePage): Applied {
  const reached = page.hasMore ? Math.max(0, ...page.messages.map((message) => message.rev)) : page.rev;
  return {
    window: { ...window, syncedRev: Math.max(window.syncedRev ?? 0, reached) },
    keep: page.messages.filter((message) => message.seq >= window.oldestSeq),
  };
}

/** One message from the socket. `resync` means a change before it was missed. */
export function applyLive(window: SyncWindow, message: SocialMessage, rev: number): Applied & { resync: boolean } {
  // Nothing is held yet: a single message would leave a hole behind it.
  if (window.syncedRev === null) return { window, keep: [], resync: true };
  const next = rev === window.syncedRev + 1;
  return {
    window: next ? { ...window, syncedRev: rev } : window,
    keep: message.seq >= window.oldestSeq ? [message] : [],
    resync: rev > window.syncedRev + 1,
  };
}

export type PullPlan = { kind: 'none' } | { kind: 'latest' } | { kind: 'changes'; sinceRev: number };

export function planPull(window: SyncWindow, rev: number): PullPlan {
  if (window.syncedRev === null || rev - window.syncedRev > RESET_AFTER_REVS) return { kind: 'latest' };
  return rev > window.syncedRev ? { kind: 'changes', sinceRev: window.syncedRev } : { kind: 'none' };
}

/** Whether `incoming` should replace the copy held. */
export const isNewer = (incoming: SocialMessage, held: SocialMessage | undefined) => !held || incoming.rev >= held.rev;

export const myPosition = (conversation: Conversation, userId: string) =>
  conversation.members.find((member) => member.person.id === userId)?.seenSeq ?? 0;

/** As the server counts: from others, after the last one seen, without system and deleted messages. */
export const countUnread = (messages: readonly SocialMessage[], seenSeq: number, userId: string) =>
  messages.filter((message) => message.seq > seenSeq && message.senderId !== userId && !message.system && !message.deletedAt).length;

/** The conversation row after one of its messages changed. */
export function withMessage(conversation: Conversation, message: SocialMessage, rev: number, userId: string): Conversation {
  const isNew = message.seq > conversation.lastSeq;
  const newest = message.seq >= conversation.lastSeq && isNewer(message, isNew ? undefined : (conversation.lastMessage ?? undefined));
  // System messages do not count, as on the server.
  const counts = isNew && message.senderId !== userId && !message.system && !message.deletedAt;
  const unread = counts ? conversation.unread + 1 : conversation.unread;
  return {
    ...conversation,
    rev: Math.max(conversation.rev, rev),
    lastSeq: Math.max(conversation.lastSeq, message.seq),
    lastMessage: newest ? message : conversation.lastMessage,
    updatedAt: isNew ? message.createdAt : conversation.updatedAt,
    unread,
  };
}

/**
 * A conversation fetched from the server over the one held. The reply may have been read before
 * events that already arrived, so message facts never move backwards. Members, name and epoch
 * always come from the server.
 */
export function mergeConversation(held: Conversation | undefined, incoming: Conversation, userId: string): Conversation {
  if (!held) return incoming;
  const positions = new Map(held.members.map((member) => [member.person.id, member]));
  const members = incoming.members.map((member) => {
    const before = positions.get(member.person.id);
    if (!before) return member;
    return {
      ...member,
      deliveredSeq: Math.max(member.deliveredSeq, before.deliveredSeq),
      // A drop to 0 is receipts switched off; the caller's own position only moves forward.
      seenSeq: member.seenSeq === 0 && member.person.id !== userId ? 0 : Math.max(member.seenSeq, before.seenSeq),
    };
  });
  // What a chat is never changes: a direct chat cannot become a group with someone listening.
  const merged: Conversation = { ...incoming, kind: held.kind, members, epoch: Math.max(incoming.epoch, held.epoch) };
  if (incoming.rev < held.rev) {
    merged.rev = held.rev;
    merged.lastSeq = held.lastSeq;
    merged.lastMessage = held.lastMessage;
    merged.unread = held.unread;
    merged.updatedAt = held.updatedAt;
  }
  // A very large last message comes without its text, which may be held already.
  const { lastMessage } = merged;
  if (lastMessage?.ciphertext === null && lastMessage.id === held.lastMessage?.id && lastMessage.rev === held.lastMessage.rev) {
    merged.lastMessage = held.lastMessage;
  }
  if (myPosition(merged, userId) >= merged.lastSeq) merged.unread = 0;
  return merged;
}

/** A member's delivered and seen positions moved. Positions never move back. */
export function withReceipt(
  conversation: Conversation,
  receipt: { userId: string; deliveredSeq?: number; seenSeq?: number },
  userId: string,
): Conversation {
  const members = conversation.members.map((member) =>
    member.person.id === receipt.userId
      ? {
          ...member,
          deliveredSeq: Math.max(member.deliveredSeq, receipt.deliveredSeq ?? 0),
          seenSeq: Math.max(member.seenSeq, receipt.seenSeq ?? 0),
        }
      : member,
  );
  const next = { ...conversation, members };
  if (receipt.userId === userId) {
    next.unread = Math.min(conversation.unread, Math.max(0, conversation.lastSeq - myPosition(next, userId)));
  }
  return next;
}
