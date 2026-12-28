/**
 * What the engine keeps on the phone. Messages stay the ciphertext the server sent; everything else
 * that names people or holds text is sealed under a key in SecureStore.
 */
import type { Conversation, SocialMessage, SocialPerson } from '@progress-graph/core';

import type { CachedFile } from './mediaPlan';
import type { SyncWindow } from './sync';

export interface StoredConversation {
  conversation: Conversation;
  window: SyncWindow;
  /** Highest seq a notification was shown for or ruled out. */
  notifiedSeq: number;
  /** In a direct chat, the person it was with when this phone first saw it. */
  partner?: string;
}

export interface StoredPerson {
  person: SocialPerson;
  /** The first public key this phone saw for them, or the one the user accepted since. */
  pinnedKey: string | null;
  /** Keys accepted before that one, for messages made with them. */
  pastKeys?: string[];
}

export interface StoredOutgoing {
  id: string;
  conversationId: string;
  position: number;
  sealed: string;
}

export type MetaKey = 'me' | 'friends' | 'baseline' | 'drafts' | 'hidden';

export interface StoredState {
  meta: Partial<Record<MetaKey, string>>;
  conversations: StoredConversation[];
  people: StoredPerson[];
  outgoing: StoredOutgoing[];
}

/** Writes land in the order they are called. */
export interface SocialStore {
  load(): Promise<StoredState>;
  setMeta(key: MetaKey, value: string): Promise<void>;
  putConversation(row: StoredConversation): Promise<void>;
  /** With its messages, keys and unsent messages. */
  removeConversation(id: string): Promise<void>;
  putPeople(people: StoredPerson[]): Promise<void>;

  /** `reset` drops the conversation's held messages first. */
  putMessages(conversationId: string, messages: SocialMessage[], reset?: boolean): Promise<void>;
  /** Newest first, below `before` when given. */
  messages(conversationId: string, before: number | null, limit: number): Promise<SocialMessage[]>;
  message(id: string): Promise<SocialMessage | null>;

  putKey(conversationId: string, epoch: number, sealed: string): Promise<void>;
  key(conversationId: string, epoch: number): Promise<string | null>;

  putOutgoing(row: StoredOutgoing): Promise<void>;
  removeOutgoing(id: string): Promise<void>;

  files(): Promise<CachedFile[]>;
  putFile(file: CachedFile): Promise<void>;
  removeFiles(ids: string[]): Promise<void>;
}
