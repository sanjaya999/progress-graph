/** What a message notification says, and when one is due. */
import type { MessageBody, SocialMessage } from '@progress-graph/core';

import { bodyLine, firstName } from './view';

export interface MessageNotice {
  conversationId: string;
  title: string;
  body: string;
}

/** Lines shown at once; the system expands the notification to fit them. */
const NOTICE_LINES = 4;
const LINE_LENGTH = 240;

/** Messages worth a notification: new, from someone else, with something to read. Oldest first. */
export function noticeMessages(messages: readonly SocialMessage[], afterSeq: number, userId: string): SocialMessage[] {
  return messages
    .filter((message) => message.seq > afterSeq && message.senderId !== userId && !message.system && !message.deletedAt)
    .sort((a, b) => a.seq - b.seq)
    .slice(-NOTICE_LINES);
}

export function buildNotice(chat: {
  id: string;
  kind: 'dm' | 'group';
  title: string;
  messages: ReadonlyArray<{ senderName: string; body: MessageBody | null }>;
}): MessageNotice | null {
  if (!chat.messages.length) return null;
  const lines = chat.messages.map(({ senderName, body }) => {
    const line = (body ? bodyLine(body) : '') || 'New message';
    const cut = line.length > LINE_LENGTH ? `${line.slice(0, LINE_LENGTH - 1)}…` : line;
    return chat.kind === 'group' ? `${firstName(senderName)}: ${cut}` : cut;
  });
  return { conversationId: chat.id, title: chat.title, body: lines.join('\n') };
}

const PREFIX = 'social:';
/** One notification per chat: a newer one replaces it. */
export const noticeId = (conversationId: string) => `${PREFIX}${conversationId}`;
export const callNoticeId = (callId: string) => `${PREFIX}call:${callId}`;
export const isSocialNotice = (identifier: string) => identifier === 'device-link' || identifier.startsWith(PREFIX);

/** The chat a tapped notification opens, or null for any other link. */
export function chatLink(url: unknown): string | null {
  return typeof url === 'string' && /^\/chat\/[A-Za-z0-9-]{1,64}$/.test(url) ? url : null;
}
