/** Turns stored rows into what the screens show. Pure: everything secret arrives already decrypted. */
import { gifLink } from '@progress-graph/core';
import type { Conversation, MediaRef, MessageBody, SocialMessage, SocialPerson, SystemEvent } from '@progress-graph/core';

import type { ChatMedia, ChatMember, ChatReaction, SendState } from './contract';
import { cleanName } from './names';

/** Someone who left before this phone ever saw their profile. */
export const unknownPerson = (id: string): SocialPerson => ({
  id,
  username: '',
  name: 'Former member',
  avatarUrl: null,
  bio: null,
  publicKey: null,
  keyVersion: 0,
});

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** The other person's name, the group's name, or its members' first names. */
export function chatTitle(conversation: Conversation, title: string | null, userId: string): string {
  const others = conversation.members.filter((member) => member.person.id !== userId).map((member) => member.person);
  if (conversation.kind === 'dm') return others[0]?.name ?? 'Chat';
  const name = title && cleanName(title);
  if (name) return name;
  if (!others.length) return 'Group';
  const names = others.slice(0, 3).map((person) => firstName(person.name));
  return others.length > 3 ? `${names.join(', ')} +${others.length - 3}` : names.join(', ');
}

const MEDIA_WORDS: Record<MediaRef['kind'], [string, string]> = {
  photo: ['Photo', 'photos'],
  gif: ['GIF', 'GIFs'],
  voice: ['Voice message', 'voice messages'],
};

/** What a bubble shows. A message that is only a link to a GIF shows the GIF in place of the address. */
export function shownContent(messageId: string, text: string, media: ChatMedia[]): { text: string; media: ChatMedia[] } {
  const link = media.length ? null : gifLink(text);
  return link ? { text: '', media: [{ id: `${messageId}:gif`, kind: 'gif', key: '', mime: 'image/gif', bytes: 0, link }] } : { text, media };
}

/** One line for a message: its text, or what it carries. */
export function bodyLine(body: { text: string; media?: ReadonlyArray<Pick<MediaRef, 'kind'>> }): string {
  const text = body.text.replace(/\s+/g, ' ').trim();
  if (text) return !body.media?.length && gifLink(text) ? MEDIA_WORDS.gif[0] : text;
  const media = body.media ?? [];
  if (!media.length) return '';
  const [one, many] = MEDIA_WORDS[media[0].kind];
  return media.length === 1 ? one : media.every((item) => item.kind === media[0].kind) ? `${media.length} ${many}` : `${media.length} files`;
}

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** A sentence for a system event. `nameOf` returns "You" for this account. */
export function systemLine(event: SystemEvent, senderId: string, userId: string, nameOf: (id: string) => string): string {
  const sender = nameOf(senderId);
  switch (event.type) {
    case 'created':
      return `${sender} started the chat`;
    case 'renamed':
      return `${sender} changed the name`;
    case 'joined': {
      const names = Array.isArray(event.userIds) ? event.userIds.map(nameOf) : [];
      if (!names.length) return `${sender} added someone`;
      return `${sender} added ${names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} others` : names.join(', ')}`;
    }
    case 'left':
      return `${sender} left`;
    case 'removed':
      return `${sender} removed ${nameOf(event.userId)}`;
    case 'compare':
      return `${sender} turned Compare ${event.on ? 'on' : 'off'}`;
    case 'call': {
      const kind = event.video ? 'Video call' : 'Voice call';
      if (event.outcome === 'answered') return `${kind} · ${minutes(event.seconds)}`;
      if (senderId === userId) return `${kind} · ${event.outcome === 'declined' ? 'Declined' : 'No answer'}`;
      return event.outcome === 'declined' ? `${kind} · Declined` : `Missed ${kind.toLowerCase()}`;
    }
    // From a newer server.
    default:
      return 'The chat changed';
  }
}

export interface PreviewInput {
  message: SocialMessage | null;
  /** Null when this phone has no key for it. */
  body: MessageBody | null;
  /** False when the server could have written it. */
  trusted?: boolean;
  kind: Conversation['kind'];
  userId: string;
  nameOf: (id: string) => string;
}

/** "You: photo", "Asha: on my way" in a group, the text alone from the other person in a DM. */
export function previewLine({ message, body, trusted = true, kind, userId, nameOf }: PreviewInput): string {
  if (!message) return '';
  if (message.system) return systemLine(message.system, message.senderId, userId, nameOf);
  const line = message.deletedAt ? 'Deleted message' : !body ? 'Encrypted message' : trusted ? bodyLine(body) : 'Not verified';
  if (message.senderId === userId) return `You: ${line}`;
  return kind === 'group' ? `${firstName(nameOf(message.senderId))}: ${line}` : line;
}

/** How far one of this account's own messages got: the slowest member decides. */
export function sendState(seq: number, others: ReadonlyArray<Pick<ChatMember, 'deliveredSeq' | 'seenSeq'>>): SendState {
  if (!others.length) return 'sent';
  if (others.every((member) => member.seenSeq >= seq)) return 'seen';
  if (others.every((member) => Math.max(member.deliveredSeq, member.seenSeq) >= seq)) return 'delivered';
  return 'sent';
}

/** In a group, whose reading ends at each message: seq → people. Rows are newest first. */
export function readersBySeq(
  rows: ReadonlyArray<Pick<SocialMessage, 'seq'>>,
  others: ReadonlyArray<Pick<ChatMember, 'person' | 'seenSeq'>>,
): Map<number, SocialPerson[]> {
  const readers = new Map<number, SocialPerson[]>();
  for (const { person, seenSeq } of others) {
    if (!seenSeq) continue;
    const row = rows.find((candidate) => candidate.seq <= seenSeq);
    if (row) readers.set(row.seq, [...(readers.get(row.seq) ?? []), person]);
  }
  return readers;
}

/** Reactions by emoji, first used first, with changes this phone has not confirmed yet laid over. */
export function groupReactions(
  reactions: ReadonlyArray<{ emoji: string; userId: string }>,
  userId: string,
  pending?: ReadonlyMap<string, boolean>,
): ChatReaction[] {
  const groups = new Map<string, Set<string>>();
  for (const reaction of reactions) {
    const users = groups.get(reaction.emoji) ?? new Set<string>();
    users.add(reaction.userId);
    groups.set(reaction.emoji, users);
  }
  pending?.forEach((on, emoji) => {
    const users = groups.get(emoji) ?? new Set<string>();
    if (on) users.add(userId);
    else users.delete(userId);
    groups.set(emoji, users);
  });
  return [...groups]
    .filter(([, users]) => users.size > 0)
    .map(([emoji, users]) => ({ emoji, userIds: [...users], mine: users.has(userId) }));
}
