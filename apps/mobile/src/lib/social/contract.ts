/**
 * What the screens use from the social engine. `index.ts` implements it; screens import from
 * there and never touch keys, ciphertext, the socket or the message store.
 */
import type {
  CallSignal,
  CallSummary,
  ConversationKind,
  Duel,
  DuelRange,
  FriendsList,
  FriendState,
  LiveServerEvent,
  MediaRef,
  ReplyRef,
  ReportReason,
  SocialPerson,
  SocialProfile,
  SystemEvent,
} from '@progress-graph/core';

/** Where this device stands. `off` is offline mode or signed out: show nothing. */
export type SocialStatus =
  | { state: 'off' }
  | { state: 'loading' }
  /** No username yet: show the setup screen. */
  | { state: 'setup'; suggested: { name: string; username: string; avatarUrl: string | null } }
  /** The account has messages, but this device has no key: link, recovery code or start over. */
  | { state: 'locked' }
  | { state: 'ready'; me: SocialProfile };

export interface ChatMember {
  person: SocialPerson;
  role: 'admin' | 'member';
  deliveredSeq: number;
  seenSeq: number;
  compare: boolean;
  online: boolean;
  typing: boolean;
  /** Their key is not the one this device first saw. */
  keyChanged: boolean;
}

export interface Chat {
  id: string;
  kind: ConversationKind;
  /** The other person's name, the group's name, or its members' first names. */
  title: string;
  /** Members except this account. */
  others: ChatMember[];
  me: ChatMember;
  /** "You: photo", "Asha: on my way", or empty. Already decrypted. */
  preview: string;
  lastAt: string;
  unread: number;
  muted: boolean;
  /** Why nothing can be sent in a direct chat, ready to show; null when it can. */
  closed: string | null;
  call: CallSummary | null;
}

export interface ChatReaction {
  emoji: string;
  userIds: string[];
  mine: boolean;
}

export type SendState = 'sending' | 'failed' | 'sent' | 'delivered' | 'seen';

/**
 * The message a reply answers, as this phone holds it. `claimed` when it does not: then the words are
 * only what the sender of the reply says they were.
 */
export type Quoted = ReplyRef & { claimed?: boolean };

export interface ChatMessage {
  id: string;
  /** Null until the server has it. */
  seq: number | null;
  sender: SocialPerson;
  mine: boolean;
  createdAt: string;
  edited: boolean;
  deleted: boolean;
  /** This device has no key for it. */
  locked: boolean;
  text: string;
  media: ChatMedia[];
  replyTo: Quoted | null;
  reactions: ChatReaction[];
  /** Only on this account's own messages. */
  state: SendState | null;
  /** In a group, who has read exactly up to here. Draw their small faces under the message. */
  seenBy: SocialPerson[];
  /** For a system event, `text` is a ready sentence such as "Asha left". */
  system: SystemEvent | null;
  /** Why sending failed, when `state` is `failed`. */
  error?: string;
  /** Its key came from neither the pinned nor the current key of a member, so it may not be from `sender`. */
  unverified?: boolean;
}

export interface ChatMedia extends MediaRef {
  /** A file already on this phone, for a picture still being sent. */
  localUri?: string;
  /** Where a GIF sent as a link is loaded from. Nothing of it is stored or encrypted; see `gifLink`. */
  link?: string;
}

/** A photo, GIF or recording picked on this phone, before compression. */
export interface Attachment {
  uri: string;
  kind: MediaRef['kind'];
  mime: string;
  width?: number;
  height?: number;
  seconds?: number;
  waveform?: number[];
}

export interface ThreadState {
  /** Newest first, as an inverted list wants them. */
  messages: ChatMessage[];
  loading: boolean;
  hasMore: boolean;
  loadMore: () => void;
}

export interface SocialHooks {
  useSocialStatus: () => SocialStatus;
  /** Newest first. */
  useChats: () => { chats: Chat[]; loading: boolean; error: string | null; refresh: () => Promise<void> };
  useChat: (conversationId: string) => Chat | null;
  useThread: (conversationId: string) => ThreadState;
  usePeople: () => FriendsList & { loading: boolean; refresh: () => Promise<void> };
  /** Unread chats that are not muted plus friend requests, for the badge on the chats button. */
  useSocialBadge: () => number;
  useDuel: (range: DuelRange, conversationId?: string) => { duel: Duel | null; loading: boolean; refresh: () => Promise<void> };
  /** A decrypted file's local URI; null while it loads. */
  useMediaUri: (media: ChatMedia) => { uri: string | null; failed: boolean; retry: () => void };
  /** Devices asking for this account's key, kept fresh while mounted. */
  usePendingLinks: () => Array<{ id: string; checkCode: string; createdAt: string; name?: string | null; expiresAt?: string }>;
  /** A recovery code the person has not said they saved; null when there is none. Show it until they do. */
  useUnsavedCode: () => string | null;
}

export interface SocialActions {
  // Setup. A new recovery code stays sealed on this phone until `confirmRecoveryCode`.
  createProfile: (input: { username: string; name: string; bio?: string; avatar?: Attachment }) => Promise<{ recoveryCode: string }>;
  updateProfile: (input: Partial<Pick<SocialProfile, 'username' | 'name' | 'bio' | 'readReceipts' | 'showOnline'>>) => Promise<void>;
  setAvatar: (picture: Attachment | null) => Promise<void>;
  recover: (code: string) => Promise<void>;
  newRecoveryCode: () => Promise<string>;
  /** The person saved it: this phone forgets it. */
  confirmRecoveryCode: () => Promise<void>;
  /** Shows `checkCode` until another device approves. Resolves once linked. */
  startLink: () => Promise<{ checkCode: string; done: Promise<void>; cancel: () => void }>;
  pendingLinks: () => Promise<Array<{ id: string; checkCode: string; createdAt: string; name?: string | null; expiresAt?: string }>>;
  approveLink: (id: string, code?: string) => Promise<void>;
  refuseLink: (id: string) => Promise<void>;
  /** A new identity: old messages become unreadable. */
  startOver: () => Promise<{ recoveryCode: string }>;

  findPerson: (username: string) => Promise<{ person: SocialPerson; state: FriendState } | null>;
  requestFriend: (userId: string) => Promise<void>;
  acceptFriend: (userId: string) => Promise<void>;
  removeFriend: (userId: string) => Promise<void>;
  block: (userId: string) => Promise<void>;
  unblock: (userId: string) => Promise<void>;
  blocked: () => Promise<SocialPerson[]>;
  report: (userId: string, reason: ReportReason, note?: string) => Promise<void>;
  /** The code two people compare, and accepting a changed key. */
  safetyCode: (userId: string) => Promise<string>;
  /** `code` is the one that was compared. Rejects when their key changed again since. */
  trustKey: (userId: string, code: string) => Promise<void>;

  /** Returns the chat's id, making the chat the first time. */
  openDirect: (userId: string) => Promise<string>;
  createGroup: (title: string, userIds: string[]) => Promise<string>;
  renameGroup: (conversationId: string, title: string) => Promise<void>;
  addMembers: (conversationId: string, userIds: string[]) => Promise<void>;
  removeMember: (conversationId: string, userId: string) => Promise<void>;
  setRole: (conversationId: string, userId: string, role: 'admin' | 'member') => Promise<void>;
  leave: (conversationId: string) => Promise<void>;
  setMuted: (conversationId: string, muted: boolean) => Promise<void>;
  setCompare: (conversationId: string, compare: boolean) => Promise<void>;

  /** Appears at once as `sending`, survives a restart and retries. */
  send: (conversationId: string, input: { text: string; attachments?: Attachment[]; replyTo?: ReplyRef }) => Promise<void>;
  /** Deletes picked or recorded files that will not be sent. */
  dropFiles: (uris: string[]) => void;
  retry: (messageId: string) => void;
  discard: (messageId: string) => void;
  edit: (messageId: string, text: string) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  toggleReaction: (messageId: string, emoji: string) => Promise<void>;
  /** The open chat on screen; null when it closes. Marks messages seen and silences its notifications. */
  setActiveChat: (conversationId: string | null) => void;
  /** Whether the open chat's newest messages are on screen. Only then are they marked seen. */
  setAtNewest: (atNewest: boolean) => void;
  typing: (conversationId: string, on: boolean) => void;
  searchGifs: (query: string) => Promise<Array<{ id: string; previewUrl: string; url: string; width: number; height: number }> | null>;
}

/** What `features/calls` needs, and nothing else does. */
export interface SocialCallBridge {
  deviceId: () => Promise<string>;
  onEvent: (listener: (event: Extract<LiveServerEvent, { t: 'call' }>) => void) => () => void;
  /**
   * Already decrypted and validated, from a member, under a key a member made. `keyChanged` when
   * the sender's key is not the one pinned for them: say that their security code changed.
   */
  onSignal: (
    listener: (event: { conversationId: string; callId: string; fromUserId: string; fromDeviceId: string; keyChanged: boolean; signal: CallSignal }) => void,
  ) => () => void;
  sendSignal: (to: { conversationId: string; callId: string; userId: string; deviceId: string }, signal: CallSignal) => Promise<void>;
  startCall: (conversationId: string, video: boolean) => Promise<CallSummary>;
  joinCall: (callId: string) => Promise<CallSummary>;
  /** Refreshes this device's place in the call, every minute. It never joins. Rejects when the server is out of reach. */
  stillHere: (callId: string) => Promise<'here' | 'moved' | 'ended'>;
  leaveCall: (callId: string) => Promise<void>;
  declineCall: (callId: string) => Promise<void>;
  iceServers: () => Promise<Array<{ urls: string[]; username?: string; credential?: string }>>;
  /** True while the socket is up. Restart ICE after it returns. */
  onConnection: (listener: (connected: boolean) => void) => () => void;
  /**
   * Rings, or stops ringing, for a push that arrived while the app was in the background or closed.
   * Register it at module scope: no screen is mounted then. Return true once handled; without a
   * handler the engine posts "Incoming call" on the `calls` channel, which opens the chat. Timers
   * longer than 0 ms do not run there.
   */
  setPushHandler: (handler: ((call: IncomingCallPush) => Promise<boolean>) | null) => void;
}

export interface IncomingCallPush {
  conversationId: string;
  callId: string;
  /** The person's or group's name, already decrypted. */
  title: string;
  video: boolean;
  /** False once it was answered elsewhere, declined or ended: stop ringing. */
  ringing: boolean;
}
