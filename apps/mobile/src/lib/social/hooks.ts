/** The hooks of contract.ts, reading snapshots from whichever account is open. */
import type { Duel, DuelRange, FriendsList } from '@progress-graph/core';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '../auth';
import { startBackground } from './background';
import type { Chat, SocialHooks, ThreadState } from './contract';
import type { Engine, PendingLink } from './engine';
import { attachSocial, currentEngine, detachSocial, followEngine, onSession, socialStatus } from './session';

const NO_CHATS: Chat[] = [];
const NO_PEOPLE: FriendsList = { friends: [], incoming: [], outgoing: [] };
const NO_THREAD: ThreadState = { messages: [], loading: false, hasMore: false, loadMore: () => {} };
const NO_LINKS: PendingLink[] = [];

const useEngine = () => useSyncExternalStore(onSession, currentEngine);

/** One value of the engine. `read` must return the same reference until its topic is announced. */
function useEngineValue<T>(topic: string, read: (engine: Engine) => T, none: T): T {
  const subscribe = useCallback(
    (listener: () => void) => {
      const endSession = onSession(listener);
      const endTopic = followEngine((engine) => engine.on(topic, listener));
      return () => {
        endSession();
        endTopic();
      };
    },
    [topic],
  );
  return useSyncExternalStore(subscribe, () => {
    const engine = currentEngine();
    return engine ? read(engine) : none;
  });
}

const useReady = () => useEngineValue('status', (engine) => engine.status().state === 'ready', false);

/** Failures already show as `error`, or as the old list staying where it is. */
const quietly = async (task: Promise<unknown> | undefined) => {
  await task?.catch(() => {});
};

export const useSocialStatus: SocialHooks['useSocialStatus'] = () => {
  const subscribe = useCallback((listener: () => void) => {
    const endSession = onSession(listener);
    const endTopic = followEngine((engine) => engine.on('status', listener));
    return () => {
      endSession();
      endTopic();
    };
  }, []);
  return useSyncExternalStore(subscribe, socialStatus);
};

export const useChats: SocialHooks['useChats'] = () => {
  const chats = useEngineValue('chats', (engine) => engine.chats(), NO_CHATS);
  const loading = useEngineValue('chats', (engine) => engine.chatsLoading(), false);
  const error = useEngineValue('chats', (engine) => engine.chatsError(), null);
  const refresh = useCallback(() => quietly(currentEngine()?.refresh()), []);
  return useMemo(() => ({ chats, loading, error, refresh }), [chats, loading, error, refresh]);
};

export const useChat: SocialHooks['useChat'] = (conversationId) =>
  useEngineValue('chats', (engine) => engine.chats().find((chat) => chat.id === conversationId) ?? null, null);

export const useThread: SocialHooks['useThread'] = (conversationId) => {
  const engine = useEngine();
  useEffect(() => engine?.openThread(conversationId), [engine, conversationId]);
  return useEngineValue(`thread:${conversationId}`, (current) => current.thread(conversationId), NO_THREAD);
};

export const usePeople: SocialHooks['usePeople'] = () => {
  const people = useEngineValue('people', (engine) => engine.people(), NO_PEOPLE);
  const loading = useEngineValue('people', (engine) => engine.peopleLoading(), false);
  const refresh = useCallback(() => quietly(currentEngine()?.refreshPeople()), []);
  return useMemo(() => ({ ...people, loading, refresh }), [people, loading, refresh]);
};

export const useSocialBadge: SocialHooks['useSocialBadge'] = () => {
  const unread = useEngineValue('chats', (engine) => engine.chats().filter((chat) => chat.unread > 0 && !chat.muted).length, 0);
  const requests = useEngineValue('people', (engine) => engine.people().incoming.length, 0);
  return unread + requests;
};

export const useDuel: SocialHooks['useDuel'] = (range: DuelRange, conversationId?: string) => {
  const engine = useEngine();
  const isReady = useReady();
  const [held, setHeld] = useState<{ engine: Engine; key: string; duel: Duel | null } | null>(null);
  const [isRefreshing, setRefreshing] = useState(false);
  const key = `${range}:${conversationId ?? ''}`;

  const load = useCallback(
    async (isCurrent: () => boolean) => {
      if (!engine || !isReady) return;
      const duel = await engine.compare(range, conversationId).catch(() => null);
      // Without a connection the last figures stay.
      if (isCurrent()) setHeld((last) => (duel || last?.key !== key ? { engine, key, duel } : last));
    },
    [engine, isReady, range, conversationId, key],
  );

  useEffect(() => {
    let isCurrent = true;
    void load(() => isCurrent);
    return () => {
      isCurrent = false;
    };
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(() => true);
    setRefreshing(false);
  }, [load]);

  const isHeld = held?.engine === engine && held?.key === key;
  return { duel: isHeld ? held.duel : null, loading: isRefreshing || (isReady && !isHeld), refresh };
};

export const useMediaUri: SocialHooks['useMediaUri'] = (media) => {
  const engine = useEngine();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ id: string; uri: string | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!engine) return;
    let isCurrent = true;
    const load = attempt === 0 ? engine.mediaUri(media) : engine.reloadMedia(media);
    load.then(
      (uri) => {
        if (isCurrent) setResult({ id: media.id, uri, failed: false });
      },
      () => {
        if (isCurrent) setResult({ id: media.id, uri: null, failed: true });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [engine, media, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((count) => count + 1);
  }, []);

  const loaded = result?.id === media.id ? result : null;
  // Known before the first frame, so a picture seen before does not flash its blur.
  const known = attempt === 0 ? (engine?.knownUri(media) ?? null) : null;
  return { uri: loaded?.uri ?? known, failed: loaded?.failed ?? false, retry };
};

export const usePendingLinks: SocialHooks['usePendingLinks'] = () => {
  const engine = useEngine();
  const isReady = useReady();
  useEffect(() => {
    if (isReady) void quietly(engine?.refreshLinks());
  }, [engine, isReady]);
  return useEngineValue('links', (current) => current.links(), NO_LINKS);
};

export const useUnsavedCode: SocialHooks['useUnsavedCode'] = () => useEngineValue('code', (engine) => engine.unsavedCode(), null);

/** Opens the signed-in account's messages and keeps them reachable in the background. Mounted once. */
export function useSocialEngine(): void {
  const { status, account } = useAuth();
  const userId = status === 'signedIn' ? account?.id : undefined;
  const isOut = status === 'signedOut' || status === 'offline';

  useEffect(() => {
    if (isOut) void detachSocial();
    if (!userId) return;
    void attachSocial(userId);
    // Tries again when the phone's storage refused.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void attachSocial(userId);
    });
    return () => subscription.remove();
  }, [userId, isOut]);

  const isReady = useReady();
  useEffect(() => {
    if (!isReady) return;
    void quietly(startBackground());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void quietly(startBackground());
    });
    return () => subscription.remove();
  }, [isReady, userId]);
}
