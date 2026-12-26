/**
 * What one line of a chat draws, worked out from its neighbours. Pure, and it hands back the same
 * object while nothing changed, so a memoized row stays still when a message arrives.
 */
import type { SocialPerson } from '@progress-graph/core';

import type { ChatMessage, SendState } from '../../../lib/social/contract';

/** Messages further apart than this start a new group with its own time. */
const GROUP_MS = 5 * 60_000;

export interface ThreadRow {
  key: string;
  message: ChatMessage;
  /** The first message of its day. */
  startsDay: boolean;
  /** Set on the first unread message: how many there were when the chat opened. */
  unread: number;
  /** Top and bottom of a run of bubbles by one person. */
  first: boolean;
  last: boolean;
  /** Shown under the run's last bubble. */
  showTime: boolean;
  state: SendState | null;
  /** Whose reading ends here. */
  readers: SocialPerson[];
}

export interface RowOptions {
  isGroup: boolean;
  /** The other person of a direct chat. */
  partner: SocialPerson | null;
  /** The first message that was unread when the chat opened. */
  unreadFrom: string | null;
  unreadCount: number;
}

interface Moment {
  at: number;
  day: number;
}

const moments = new WeakMap<ChatMessage, Moment>();
function momentOf(message: ChatMessage): Moment {
  const known = moments.get(message);
  if (known) return known;
  const date = new Date(message.createdAt);
  const moment = { at: date.getTime(), day: date.getFullYear() * 10_000 + date.getMonth() * 100 + date.getDate() };
  moments.set(message, moment);
  return moment;
}

const samePeople = (a: SocialPerson[], b: SocialPerson[]) => a === b || (a.length === b.length && a.every((person, i) => person === b[i]));

function sameRow(a: ThreadRow, b: ThreadRow): boolean {
  return (
    a.message === b.message &&
    a.startsDay === b.startsDay &&
    a.unread === b.unread &&
    a.first === b.first &&
    a.last === b.last &&
    a.showTime === b.showTime &&
    a.state === b.state &&
    samePeople(a.readers, b.readers)
  );
}

const NOBODY: SocialPerson[] = [];

/** `messages` are newest first, as the inverted list wants them. */
export function buildRows(
  messages: readonly ChatMessage[],
  { isGroup, partner, unreadFrom, unreadCount }: RowOptions,
  previous?: ReadonlyMap<string, ThreadRow>,
): ThreadRow[] {
  /** Whether two neighbours belong to one run of bubbles. */
  const joined = (older: ChatMessage | undefined, newer: ChatMessage | undefined) =>
    older !== undefined &&
    newer !== undefined &&
    !older.system &&
    !newer.system &&
    older.sender.id === newer.sender.id &&
    newer.id !== unreadFrom &&
    momentOf(older).day === momentOf(newer).day &&
    momentOf(newer).at - momentOf(older).at < GROUP_MS;

  return messages.map((message, index) => {
    const older = messages[index + 1];
    const newer = messages[index - 1];
    const last = !joined(message, newer);
    const isSeen = index === 0 && message.state === 'seen';
    // One state under the newest message; every failed one says so.
    const state = message.state === 'failed' || index === 0 ? message.state : null;
    const row: ThreadRow = {
      key: message.id,
      message,
      startsDay: !older || momentOf(older).day !== momentOf(message).day,
      unread: message.id === unreadFrom ? unreadCount : 0,
      first: !joined(older, message),
      last,
      showTime: last && !message.system,
      state,
      readers: isGroup ? message.seenBy : isSeen && partner ? [partner] : NOBODY,
    };
    const known = previous?.get(row.key);
    return known && sameRow(known, row) ? known : row;
  });
}

/** Where the "new" line goes: above the oldest of the newest `unread` messages by others. */
export function firstUnread(messages: readonly ChatMessage[], unread: number, seenSeq: number): string | null {
  let found: string | null = null;
  let left = unread;
  for (const message of messages) {
    if (left === 0) break;
    if (message.mine) continue;
    if (message.seq !== null && message.seq <= seenSeq) break;
    found = message.id;
    left--;
  }
  return found;
}

/** Messages by others that arrived after `sinceId`, for the button back to the newest. */
export function newerThan(messages: readonly ChatMessage[], sinceId: string | null): number {
  if (!sinceId) return 0;
  const index = messages.findIndex((message) => message.id === sinceId);
  return index < 0 ? 0 : messages.slice(0, index).filter((message) => !message.mine && !message.system).length;
}

export interface TextPart {
  text: string;
  /** Only ever http or https. */
  url: string | null;
}

/** Characters that turn text around stay out, so an address reads the way it opens. */
const LINK = /\b(https?:\/\/|www\.)[^\s<>\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gi;
const PUNCTUATION = '.,;:!?\'"”’';

/** Where an address ends without the sentence's punctuation. One pass, whatever the text holds. */
function linkEnd(run: string): number {
  let unmatched = 0;
  for (const char of run) unmatched += char === ')' ? 1 : char === '(' ? -1 : 0;
  let end = run.length;
  for (; end > 0; end--) {
    const last = run[end - 1];
    if (last === ')' && unmatched > 0) unmatched--;
    else if (!PUNCTUATION.includes(last)) break;
  }
  return end;
}

/** Splits text around web addresses, leaving a sentence's own punctuation outside them. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let copied = 0;
  for (const match of text.matchAll(LINK)) {
    const link = match[0].slice(0, linkEnd(match[0]));
    if (link.length <= match[1].length) continue;
    if (match.index > copied) parts.push({ text: text.slice(copied, match.index), url: null });
    parts.push({ text: link, url: /^www\./i.test(link) ? `https://${link}` : link });
    copied = match.index + link.length;
  }
  if (copied < text.length) parts.push({ text: text.slice(copied), url: null });
  return parts;
}
