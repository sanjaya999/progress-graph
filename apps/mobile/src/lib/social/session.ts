/**
 * Which account's messages are open on this phone, and the device the engine runs on. One account at
 * a time: opening another one first deletes everything the last one left here.
 */
import { AppState } from 'react-native';

import { getToken } from '../api';
import { todayKey } from '../format';
import { clearSocialNotices, dismissNotice, postMessageNotice } from '../notifications';
import { loadAppMode } from '../offline';
import { readJson, removeKeys, STORAGE_KEYS, writeJson } from '../storage';
import { socialApi } from './api';
import type { SocialApi } from './api';
import type { SocialStatus } from './contract';
import { createEmitter } from './emitter';
import { createEngine } from './engine';
import type { Engine } from './engine';
import { createSealer } from './keyring';
import { createMedia, deleteSocialFiles } from './media';
import type { OpenMedia } from './media';
import { noticeId } from './notice';
import { clearCode, clearSecrets, clearSeed, deviceId, openStoreKey, random, readCode, readSeed, writeCode, writeSeed } from './secrets';
import type { SocketLike } from './socket';
import { deleteSocialDatabase, openSocialStore } from './sqliteStore';
import type { OpenStore } from './sqliteStore';

interface Session {
  userId: string;
  engine: Engine;
  /** Resolves once the phone's data is read and the server was asked. */
  started: Promise<void>;
  close(): Promise<void>;
}

let session: Session | null = null;
let isOpening = false;
let activeChat: string | null = null;
const emitter = createEmitter();
const changed = () => emitter.emit('session');

// Opening and closing run one at a time, so an account's files are never deleted while in use.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

/** A call goes on without relays rather than wait longer. */
const GET_JSON_MS = 8_000;

/** Timers of 0 ms are the only ones that also run while the app is in the background. */
const yieldNow = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function schedule(delayMs: number, task: () => void): () => void {
  const timer = setTimeout(task, delayMs);
  return () => clearTimeout(timer);
}

/** The routes, until `isOpen` says no: a request started for one account must not go out as the next. */
function apiWhile(isOpen: () => boolean): SocialApi {
  const guard = (call: (...args: never[]) => Promise<unknown>) =>
    (...args: never[]) => (isOpen() ? call(...args) : Promise.reject(new Error('Signed out')));
  return Object.fromEntries(Object.entries(socialApi).map(([name, call]) => [name, guard(call)])) as unknown as SocialApi;
}

async function erase(userId: string): Promise<void> {
  // The keys first: without them the rest cannot be read, whatever happens next.
  await clearSecrets(userId);
  await deleteSocialDatabase(userId);
  await deleteSocialFiles(userId);
  await clearSocialNotices().catch(() => {});
  await removeKeys(STORAGE_KEYS.socialOwner);
}

async function open(userId: string): Promise<Session> {
  const owner = await readJson<string>(STORAGE_KEYS.socialOwner);
  if (owner && owner !== userId) await erase(owner);
  await writeJson(STORAGE_KEYS.socialOwner, userId);

  const { key, isNew } = await openStoreKey(userId);
  if (isNew) {
    await deleteSocialDatabase(userId);
    await deleteSocialFiles(userId);
  }
  let isOpen = true;
  const store: OpenStore = await openSocialStore(userId, createSealer(key, random));
  const media: OpenMedia = await createMedia(userId, store, yieldNow);
  const engine = createEngine({
    userId,
    api: apiWhile(() => isOpen),
    store,
    storeKey: key,
    seed: {
      read: () => readSeed(userId),
      write: (seed) => (isOpen ? writeSeed(userId, seed) : Promise.reject(new Error('Signed out'))),
      clear: () => clearSeed(userId),
    },
    code: {
      read: () => readCode(userId),
      write: (code) => (isOpen ? writeCode(userId, code) : Promise.reject(new Error('Signed out'))),
      clear: () => clearCode(userId),
    },
    deviceId,
    media,
    random,
    now: Date.now,
    schedule,
    yieldNow,
    openSocket: (url) => new WebSocket(url) as unknown as SocketLike,
    async getJson(url) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), GET_JSON_MS);
      try {
        const response = await fetch(url, { credentials: 'omit', signal: abort.signal });
        if (!response.ok) throw new Error('Can’t reach the call server.');
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    },
    notify: postMessageNotice,
    clearNotice: (conversationId) => void dismissNotice(noticeId(conversationId)),
    today: todayKey,
  });
  engine.actions.setActiveChat(activeChat);
  engine.setForeground(AppState.currentState === 'active');
  return {
    userId,
    engine,
    started: engine.start(),
    async close() {
      isOpen = false;
      engine.stop();
      await media.close();
      await store.close().catch(() => {});
    },
  };
}

async function closeCurrent(): Promise<void> {
  const current = session;
  session = null;
  changed();
  await current?.close();
}

/** Opens this account's messages. Null when the phone's storage refuses; the next call tries again. */
export function attachSocial(userId: string): Promise<Session | null> {
  return enqueue(async () => {
    if (session?.userId === userId) return session;
    await closeCurrent();
    isOpening = true;
    changed();
    try {
      const next = await open(userId);
      session = next;
      next.started.catch(() => {
        if (session === next) void detachSocial();
      });
      return next;
    } catch {
      return null;
    } finally {
      isOpening = false;
      changed();
    }
  });
}

/**
 * Closes the messages and leaves them sealed on the phone, for the same account to come back to.
 * Notifications go: they hold names and text.
 */
export const detachSocial = () =>
  enqueue(async () => {
    await closeCurrent();
    await clearSocialNotices().catch(() => {});
  });

/** Closes the messages and deletes every trace of them: keys, database, files and notifications. */
export const wipeSocial = () =>
  enqueue(async () => {
    const ids = new Set([session?.userId, await readJson<string>(STORAGE_KEYS.socialOwner)]);
    await closeCurrent();
    for (const id of ids) if (id) await erase(id);
  });

/** The engine for a background task, or null when nothing may run: offline, signed out or not set up. */
export async function backgroundEngine(): Promise<Engine | null> {
  if ((await loadAppMode()) === 'offline' || !(await getToken())) return null;
  const user = await readJson<{ id?: unknown }>(STORAGE_KEYS.user);
  if (typeof user?.id !== 'string') return null;
  const opened = await attachSocial(user.id);
  if (!opened) return null;
  await opened.started;
  const { engine } = opened;
  // Kept from an earlier task that had no connection.
  if (engine.status().state === 'loading') await engine.refresh();
  return engine.status().state === 'ready' ? engine : null;
}

AppState.addEventListener('change', (state) => {
  // iOS passes through `inactive` for a call banner or the app switcher.
  if (state === 'active') session?.engine.setForeground(true);
  else if (state === 'background') session?.engine.setForeground(false);
});

// ---------------------------------------------------------------------------
// For the hooks and actions
// ---------------------------------------------------------------------------

export const currentEngine = (): Engine | null => session?.engine ?? null;

const OFF: SocialStatus = { state: 'off' };
const LOADING: SocialStatus = { state: 'loading' };
export const socialStatus = (): SocialStatus => session?.engine.status() ?? (isOpening ? LOADING : OFF);

export const onSession = (listener: () => void) => emitter.on('session', listener);

/** Connects to every engine from now on, one at a time. Returns a function that ends it. */
export function followEngine(connect: (engine: Engine) => () => void): () => void {
  let current = currentEngine();
  let disconnect = current ? connect(current) : null;
  const end = onSession(() => {
    const next = currentEngine();
    if (next === current) return;
    disconnect?.();
    current = next;
    disconnect = next ? connect(next) : null;
  });
  return () => {
    end();
    disconnect?.();
  };
}

/** Remembered here as well: a tapped notification opens a chat before the account is open. */
export function setActiveChat(conversationId: string | null) {
  activeChat = conversationId;
  currentEngine()?.actions.setActiveChat(conversationId);
}
