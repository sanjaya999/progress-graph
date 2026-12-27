/**
 * Messages while the app is closed. With Firebase in the build, a push without any content wakes the
 * app, which fetches, decrypts and posts the notification itself. Without it, Android runs a check
 * about every 15 minutes. Neither exists offline or signed out.
 */
import * as BackgroundFetch from 'expo-background-fetch';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';

import { dismissNotice, postCallNotice, postLinkNotice, prepareSocialNotifications } from '../notifications';
import { socialApi } from './api';
import type { IncomingCallPush, SocialCallBridge } from './contract';
import type { Engine } from './engine';
import { callNoticeId } from './notice';
import { deviceId } from './secrets';
import { backgroundEngine, detachSocial, wipeSocial } from './session';
import { FETCH_TASK, PUSH_TASK } from './tasks';

const CHECK_SECONDS = 15 * 60;
const TOKEN_WAIT_MS = 15_000;

type PushHandler = Parameters<SocialCallBridge['setPushHandler']>[0];
let pushHandler: PushHandler = null;
export const setPushHandler = (handler: PushHandler) => {
  pushHandler = handler;
};

// ---------------------------------------------------------------------------
// The tasks
// ---------------------------------------------------------------------------

async function ring(engine: Engine, conversationId: string, callId: string): Promise<void> {
  const call: IncomingCallPush = { conversationId, callId, ...(await engine.describeCall(conversationId, callId)) };
  if (await pushHandler?.(call).catch(() => false)) return;
  if (call.ringing) await postCallNotice(call);
  else await dismissNotice(callNoticeId(callId));
}

const isForeground = () => AppState.currentState === 'active';

export async function handlePush(payload: unknown): Promise<void> {
  // On screen the socket has already brought it.
  if (AppState.currentState === 'active') return;
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  const { t, conversationId, callId } = data ?? {};
  if (t === "link") {
    const opened = await backgroundEngine();
    if (opened && (await opened.refreshLinks()).length && !isForeground()) await postLinkNotice();
    return;
  }
  if ((t !== 'message' && t !== 'call') || typeof conversationId !== 'string') return;
  const engine = await backgroundEngine();
  if (!engine) return;
  if (t === 'message') await engine.check();
  else if (typeof callId === 'string') await ring(engine, conversationId, callId);
}

export async function handleFetch(): Promise<BackgroundFetch.BackgroundFetchResult> {
  try {
    const engine = await backgroundEngine();
    if (!engine) return BackgroundFetch.BackgroundFetchResult.NoData;
    await engine.check();
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch {
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
}

// ---------------------------------------------------------------------------
// Turning them on and off
// ---------------------------------------------------------------------------

/** This phone's Firebase token, or null in a build or on a phone without Firebase. */
async function pushToken(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), TOKEN_WAIT_MS);
  });
  try {
    const token = await Promise.race([Notifications.getDevicePushTokenAsync(), late]);
    return typeof token?.data === 'string' ? token.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function stopTask(name: string): Promise<void> {
  if (!(await TaskManager.isTaskRegisteredAsync(name))) return;
  if (name === FETCH_TASK) await BackgroundFetch.unregisterTaskAsync(name);
  else await Notifications.unregisterTaskAsync(name);
}

let savedToken: string | null = null;
let isChecking = false;
let starting: Promise<void> | null = null;
/** Rises at sign-out, so a start still waiting for Firebase does not turn anything on after it. */
let session = 0;

async function start(): Promise<void> {
  const startedIn = session;
  await prepareSocialNotifications().catch(() => {});
  const token = await pushToken();
  if (startedIn !== session) return;
  if (token) {
    try {
      // Saved again on every launch: Firebase replaces tokens, and the server drops dead ones.
      await socialApi.savePush({ token, platform: 'android', deviceId: await deviceId() });
      if (startedIn !== session) return;
      savedToken = token;
      isChecking = false;
      await Notifications.registerTaskAsync(PUSH_TASK);
      await stopTask(FETCH_TASK);
      return;
    } catch {
      // The check below stands in until the next launch or return to the app.
    }
  }
  if (isChecking || startedIn !== session) return;
  isChecking = true;
  await BackgroundFetch.registerTaskAsync(FETCH_TASK, { minimumInterval: CHECK_SECONDS, stopOnTerminate: false, startOnBoot: true });
}

/** Call whenever the account is ready and the app is on screen. Does nothing once push works. */
export function startBackground(): Promise<void> {
  if (savedToken) return Promise.resolve();
  if (starting) return starting;
  const run: Promise<void> = start().finally(() => {
    if (starting === run) starting = null;
  });
  starting = run;
  return run;
}

/** Stops pushes to this phone. Call it before the session ends, while the server still knows it. */
export async function releasePush(): Promise<void> {
  if (!(await TaskManager.isTaskRegisteredAsync(PUSH_TASK).catch(() => false))) return;
  await socialApi.removePush(await deviceId()).catch(() => {});
}

/** `wipe` deletes everything social from the phone; without it the data stays sealed for the same account. */
export async function endSocial({ wipe }: { wipe: boolean }): Promise<void> {
  session++;
  starting = null;
  savedToken = null;
  isChecking = false;
  await Promise.all([PUSH_TASK, FETCH_TASK].map((name) => stopTask(name).catch(() => {})));
  await (wipe ? wipeSocial() : detachSocial());
}
