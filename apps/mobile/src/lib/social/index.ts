/**
 * Friends, encrypted messages and calls: everything the screens use. See contract.ts.
 *
 *   import { social, useChats, callBridge } from '../../lib/social';
 *   const { chats } = useChats();
 *   await social.send(chatId, { text });
 */
import { setPushHandler } from './background';
import type { SocialActions, SocialCallBridge, SocialHooks } from './contract';
import type { EngineCallBridge } from './engine';
import {
  useChat,
  useChats,
  useDuel,
  useMediaUri,
  usePendingLinks,
  usePeople,
  useSocialBadge,
  useSocialStatus,
  useThread,
  useUnsavedCode,
} from './hooks';
import { deviceId } from './secrets';
import { currentEngine, followEngine, setActiveChat } from './session';

export { followEngine };

export type * from './contract';
export { useChat, useChats, useDuel, useMediaUri, usePendingLinks, usePeople, useSocialBadge, useSocialStatus, useThread, useUnsavedCode };

/** Unsent text of a chat, sealed on this phone. */
export const draftOf = (conversationId: string): string => currentEngine()?.draft(conversationId) ?? '';
export const setDraft = (conversationId: string, text: string): void => currentEngine()?.setDraft(conversationId, text);

type Call = (...args: unknown[]) => unknown;

/** Runs on the open account. Rejects when there is none, so a button can say why nothing happened. */
const forward = (find: (engine: NonNullable<ReturnType<typeof currentEngine>>) => unknown) =>
  (...args: unknown[]) => {
    const engine = currentEngine();
    return engine ? (find(engine) as Call)(...args) : Promise.reject(new Error('Messages aren’t ready yet. Try again in a moment.'));
  };
const action = <K extends keyof SocialActions>(name: K) => forward((engine) => engine.actions[name]) as unknown as SocialActions[K];
const bridge = <K extends keyof EngineCallBridge>(name: K) => forward((engine) => engine.callBridge[name]) as unknown as EngineCallBridge[K];

const actions: SocialActions = {
  createProfile: action('createProfile'),
  updateProfile: action('updateProfile'),
  setAvatar: action('setAvatar'),
  recover: action('recover'),
  newRecoveryCode: action('newRecoveryCode'),
  confirmRecoveryCode: action('confirmRecoveryCode'),
  startLink: action('startLink'),
  pendingLinks: action('pendingLinks'),
  approveLink: action('approveLink'),
  refuseLink: action('refuseLink'),
  startOver: action('startOver'),
  findPerson: action('findPerson'),
  requestFriend: action('requestFriend'),
  acceptFriend: action('acceptFriend'),
  removeFriend: action('removeFriend'),
  block: action('block'),
  unblock: action('unblock'),
  blocked: action('blocked'),
  report: action('report'),
  safetyCode: action('safetyCode'),
  trustKey: action('trustKey'),
  openDirect: action('openDirect'),
  createGroup: action('createGroup'),
  renameGroup: action('renameGroup'),
  addMembers: action('addMembers'),
  removeMember: action('removeMember'),
  setRole: action('setRole'),
  leave: action('leave'),
  setMuted: action('setMuted'),
  setCompare: action('setCompare'),
  send: action('send'),
  dropFiles: (uris) => currentEngine()?.actions.dropFiles(uris),
  retry: (messageId) => currentEngine()?.actions.retry(messageId),
  discard: (messageId) => currentEngine()?.actions.discard(messageId),
  edit: action('edit'),
  remove: action('remove'),
  toggleReaction: action('toggleReaction'),
  setActiveChat,
  setAtNewest: (atNewest) => currentEngine()?.actions.setAtNewest(atNewest),
  typing: (conversationId, on) => currentEngine()?.actions.typing(conversationId, on),
  searchGifs: action('searchGifs'),
};

const hooks: SocialHooks = {
  useSocialStatus,
  useChats,
  useChat,
  useThread,
  usePeople,
  useSocialBadge,
  useDuel,
  useMediaUri,
  usePendingLinks,
  useUnsavedCode,
};

/** Actions, and the hooks again for callers that prefer one import. */
export const social: SocialActions & SocialHooks = { ...actions, ...hooks };

/** Only `features/calls` uses this. Listeners may be added before an account is open and outlive it. */
export const callBridge: SocialCallBridge = {
  deviceId,
  onEvent: (listener) => followEngine((engine) => engine.callBridge.onEvent(listener)),
  onSignal: (listener) => followEngine((engine) => engine.callBridge.onSignal(listener)),
  onConnection: (listener) => followEngine((engine) => engine.callBridge.onConnection(listener)),
  sendSignal: bridge('sendSignal'),
  startCall: bridge('startCall'),
  joinCall: bridge('joinCall'),
  stillHere: bridge('stillHere'),
  leaveCall: bridge('leaveCall'),
  declineCall: bridge('declineCall'),
  iceServers: bridge('iceServers'),
  setPushHandler,
};
