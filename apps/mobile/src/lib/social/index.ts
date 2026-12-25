/**
 * Friends, encrypted messages and calls: everything the screens use. See contract.ts.
 *
 *   import { social, useChats, callBridge } from '../../lib/social';
 *   const { chats } = useChats();
 *   await social.send(chatId, { text });
 */
import type { SocialActions, SocialCallBridge, SocialHooks } from './contract';

export type * from './contract';

const later = (): never => {
  throw new Error('The social engine is not ready yet');
};
const nothing = async () => {};
const unsubscribe = () => () => {};

export const useSocialStatus: SocialHooks['useSocialStatus'] = () => ({ state: 'off' });
export const useChats: SocialHooks['useChats'] = () => ({ chats: [], loading: false, error: null, refresh: nothing });
export const useChat: SocialHooks['useChat'] = () => null;
export const useThread: SocialHooks['useThread'] = () => ({
  messages: [],
  loading: false,
  hasMore: false,
  loadMore: () => {},
});
export const usePeople: SocialHooks['usePeople'] = () => ({
  friends: [],
  incoming: [],
  outgoing: [],
  loading: false,
  refresh: nothing,
});
export const useSocialBadge: SocialHooks['useSocialBadge'] = () => 0;
export const useDuel: SocialHooks['useDuel'] = () => ({ duel: null, loading: false, refresh: nothing });
export const useMediaUri: SocialHooks['useMediaUri'] = (media) => ({
  uri: media.localUri ?? null,
  failed: false,
  retry: () => {},
});

const hooks: SocialHooks = {
  useSocialStatus,
  useChats,
  useChat,
  useThread,
  usePeople,
  useSocialBadge,
  useDuel,
  useMediaUri,
};

const actions: SocialActions = {
  createProfile: later,
  updateProfile: later,
  setAvatar: later,
  recover: later,
  newRecoveryCode: later,
  startLink: later,
  pendingLinks: later,
  approveLink: later,
  refuseLink: later,
  startOver: later,
  findPerson: later,
  requestFriend: later,
  acceptFriend: later,
  removeFriend: later,
  block: later,
  unblock: later,
  blocked: later,
  report: later,
  safetyCode: later,
  trustKey: later,
  openDirect: later,
  createGroup: later,
  renameGroup: later,
  addMembers: later,
  removeMember: later,
  setRole: later,
  leave: later,
  setMuted: later,
  setCompare: later,
  send: later,
  retry: () => {},
  discard: () => {},
  edit: later,
  remove: later,
  toggleReaction: later,
  setActiveChat: () => {},
  typing: () => {},
  searchGifs: later,
};

/** Actions, and the hooks again for callers that prefer one import. */
export const social: SocialActions & SocialHooks = { ...actions, ...hooks };

/** Only `features/calls` uses this. */
export const callBridge: SocialCallBridge = {
  deviceId: later,
  onEvent: unsubscribe,
  onSignal: unsubscribe,
  sendSignal: later,
  startCall: later,
  joinCall: later,
  leaveCall: later,
  declineCall: later,
  iceServers: later,
  onConnection: unsubscribe,
};
