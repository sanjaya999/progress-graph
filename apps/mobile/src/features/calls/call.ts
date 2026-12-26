/**
 * The phone's one call, with everything around it: ringing, the notification, sound, the background.
 * It lives outside React, because a call goes on without a screen. `index.ts` at the root of the app
 * loads it, so a push can ring while the app is closed.
 */
import { createCallController, SOCIAL_LIMITS } from '@progress-graph/core';
import type { CallRing, CallSummary, CallView, PeerTrust } from '@progress-graph/core';
import { useSyncExternalStore } from 'react';
import { AppRegistry, AppState, Vibration } from 'react-native';

import { callService } from '../../../modules/call-service';
import type { AudioRoutes, AudioRouteType, CallAction, RingingCall } from '../../../modules/call-service';
import { setCallExit } from '../../lib/callExit';
import { toast } from '../../lib/haptics';
import { callBridge } from '../../lib/social';
import { backgroundEngine, currentEngine } from '../../lib/social/session';
import { cameraFacing, platform } from './platform';
import type { Facing } from './platform';

const RING_MS = SOCIAL_LIMITS.callRingSeconds * 1_000;
const STRAIN_MS = 15_000;

function schedule(delayMs: number, task: () => void) {
  const timer = setTimeout(task, delayMs);
  return () => clearTimeout(timer);
}

const chatOf = (conversationId: string) => currentEngine()?.chats().find((chat) => chat.id === conversationId);

function trust(conversationId: string, id: string): PeerTrust {
  const member = chatOf(conversationId)?.others.find(({ person }) => person.id === id);
  if (!member?.person.publicKey) return 'unknown';
  return member.keyChanged ? 'changed' : 'known';
}

/** Blocking ends a friendship and closes the DM, so only someone else in a group can be blocked and call. */
async function isBlocked(id: string): Promise<boolean> {
  const engine = currentEngine();
  if (!engine || engine.people().friends.some((person) => person.id === id)) return false;
  const blocked = await engine.actions.blocked().catch(() => []);
  return blocked.some((person) => person.id === id);
}

function mayRing(call: CallRing) {
  const chat = chatOf(call.conversationId);
  if (chat?.muted) return false;
  return chat?.kind !== 'group' || !call.startedBy || isBlocked(call.startedBy).then((is) => !is);
}

const controller = createCallController({
  ...platform,
  bridge: callBridge,
  schedule,
  now: Date.now,
  trust,
  mayRing,
  reread: () => void currentEngine()?.refresh().catch(() => {}),
});
setCallExit(controller.leaveNow);

interface CallState {
  view: CallView | null;
  /** The call fills the screen. Otherwise a small banner leads back to it. */
  isOpen: boolean;
  /** Answered before the account was open; it joins as soon as it is. */
  isAnswering: boolean;
  facing: Facing;
  sound: AudioRoutes;
  /** The name to show before the chat is loaded. */
  title: string;
  /** A chat shows its own banner, so the floating one hides. */
  banners: number;
}

const SILENT: AudioRoutes = { current: null, routes: [] };
let state: CallState = { view: null, isOpen: false, isAnswering: false, facing: 'user', sound: SILENT, title: '', banners: 0 };
const listeners = new Set<() => void>();

function set(change: Partial<CallState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useCall = () => useSyncExternalStore(subscribe, () => state);

// ---------------------------------------------------------------------------
// The phone around the call
// ---------------------------------------------------------------------------

let userId: string | null = null;
let isActive = AppState.currentState === 'active';
controller.setOnScreen(isActive);
/** The call that rings, and whether it does so on screen. */
let rung: string | null = null;
let ringUntil = 0;
let ongoing: string | null = null;
let endStrain: (() => void) | null = null;
let releaseTask: (() => void) | null = null;
let isEarOff = false;
let answerWithVideo = false;

const isOn = (view: CallView | null) => view !== null && view.phase !== 'incoming' && view.phase !== 'ended';

function titleOf(conversationId: string): string {
  return chatOf(conversationId)?.title ?? state.title;
}

function ring(view: CallView) {
  const key = `${view.callId} ${isActive}`;
  if (rung === key || !view.callId) return;
  if (!rung?.startsWith(view.callId)) ringUntil = Date.now() + RING_MS;
  rung = key;
  const call = { callId: view.callId, conversationId: view.conversationId, title: titleOf(view.conversationId), video: view.isVideo, until: ringUntil };
  if (!callService) {
    if (isActive) Vibration.vibrate([0, 700, 500], true);
  } else if (isActive) {
    callService.ringInApp(call);
  } else {
    callService.showIncoming(call);
  }
}

function silence() {
  if (!rung) return;
  rung = null;
  if (callService) callService.stopRinging();
  else Vibration.cancel();
}

/** Keeps the phone's side in line with the call. Every change goes through here. */
function sync() {
  const { view } = state;
  if (view?.phase === 'incoming' && !state.isAnswering) ring(view);
  else silence();

  if (!view || !isOn(view)) {
    if (ongoing !== null) endOngoing();
    return;
  }
  if (ongoing === null) {
    callService?.startAudio(view.isVideo);
    const watch = () => {
      controller.setStrained(callService?.isStrained() ?? false);
      endStrain = schedule(STRAIN_MS, watch);
    };
    watch();
  }
  // The sound is part of the key: the service may use the microphone only once it is allowed.
  const notice = { title: titleOf(view.conversationId), video: view.isVideo, answeredAt: view.answeredAt, camera: view.video };
  const key = JSON.stringify([notice, view.isMicrophoneBlocked, view.phase === 'starting']);
  if (key !== ongoing) {
    ongoing = key;
    void callService?.showOngoing(notice).catch(() => {});
  }
  callService?.setRingback(view.phase === 'calling');
  syncEar();
}

/** At the ear, the screen goes dark and takes no taps. */
function syncEar() {
  const { view, sound, isOpen } = state;
  const isPictureless = !view?.video && !view?.peers.some((peer) => peer.video);
  const isWanted = isOn(view) && isPictureless && isOpen && isActive && sound.current === 'earpiece';
  if (isWanted === isEarOff) return;
  isEarOff = isWanted;
  callService?.setProximity(isWanted);
}

function endOngoing() {
  ongoing = null;
  endStrain?.();
  endStrain = null;
  controller.setHeld(false);
  callService?.setRingback(false);
  callService?.stopAudio();
  void callService?.stopOngoing().catch(() => {});
  releaseTask?.();
  releaseTask = null;
  set({ sound: SILENT });
  syncEar();
}

controller.subscribe(() => {
  const view = controller.view();
  const wasOn = state.view !== null && state.view.phase !== 'ended';
  const isNew = view !== null && view.phase !== 'ended' && !wasOn;
  set({
    view,
    facing: cameraFacing(),
    ...(isNew ? { isOpen: true } : null),
    ...(view ? null : { isOpen: false, isAnswering: false }),
  });
  sync();
  // Nothing of the app may stay visible over the lock screen after the call.
  if (!view && wasShown) hidden();
});

let wasShown = false;
/** The call screen has drawn, or has gone. */
export function shown() {
  wasShown = true;
  callService?.callScreenShown();
}
export function hidden() {
  wasShown = false;
  callService?.callScreenGone();
}

// ---------------------------------------------------------------------------
// Leaving and returning to the app
// ---------------------------------------------------------------------------

AppState.addEventListener('change', (next) => {
  // `inactive` is a passing state on iOS.
  if (next === 'inactive') return;
  isActive = next === 'active';
  const { view } = state;
  // Timers sleep in the background, so a call that stopped ringing meanwhile may still be here.
  if (isActive && view?.phase === 'incoming' && view.callId && Date.now() > ringUntil) controller.stopRinging(view.callId);
  controller.setOnScreen(isActive);
  sync();
});

// ---------------------------------------------------------------------------
// Pushes and the notification's buttons
// ---------------------------------------------------------------------------

const callerOf = (callId: string) => currentEngine()?.chats().find(({ call }) => call?.id === callId)?.call?.startedBy;

/** The chats may still be on their way in from the server's answer. Only timers of 0 ms run in the background. */
async function findCaller(callId: string): Promise<string | undefined> {
  for (let tries = 0; tries < 40 && !callerOf(callId); tries++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return callerOf(callId);
}

function show(call: RingingCall) {
  set({ title: call.title });
  controller.ring({ callId: call.callId, conversationId: call.conversationId, video: call.video, startedBy: callerOf(call.callId) });
}

callBridge.setPushHandler(async (push) => {
  // Without the native side, the engine's own notification has to do.
  if (!callService) return false;
  if (push.ringing) {
    await findCaller(push.callId);
    show(push);
  } else {
    controller.stopRinging(push.callId);
    // It may ring from before this process started.
    if (callService.getRinging()?.callId === push.callId) {
      callService.stopRinging();
      callService.callScreenGone();
    }
  }
  return true;
});

function act({ type, callId }: CallAction) {
  if (type === 'hangUp') return controller.hangUp();
  const ringing = callService?.getRinging();
  if (ringing && ringing.callId === callId) show(ringing);
  set({ isOpen: state.view !== null });
  if (type === 'answer' && state.view?.callId === callId) void answer(state.view.isVideo);
}

callService?.addListener('onAction', act);
callService?.addListener('onRoutes', (sound) => {
  set({ sound });
  syncEar();
});

callService?.addListener('onPhoneCall', ({ on }) => controller.setHeld(on));

AppRegistry.registerHeadlessTask('CallKeepAlive', () => () =>
  new Promise<void>((resolve) => {
    if (isOn(state.view)) releaseTask = resolve;
    else resolve();
  }),
);

AppRegistry.registerHeadlessTask('CallDecline', () => async ({ callId }: { callId: string }) => {
  controller.stopRinging(callId);
  const engine = await backgroundEngine();
  const caller = await findCaller(callId);
  if (caller) controller.hush(caller);
  await engine?.callBridge.declineCall(callId).catch(() => {});
});

// ---------------------------------------------------------------------------
// For the screens
// ---------------------------------------------------------------------------

/** What a notification started this app for. Asked once a screen is there to show it. */
export function resume() {
  const action = callService?.takeAction();
  if (action) act(action);
  // Opened from the launcher while a call rings.
  const ringing = callService?.getRinging();
  if (ringing && !state.view) show(ringing);
}

/** The open account. Null ends the call. */
export function setUser(next: string | null) {
  userId = next;
  controller.setUser(next);
  if (next && state.isAnswering) void answer(answerWithVideo);
}

/** Calls the app missed the start of. */
export function observe(call: CallSummary) {
  if (call.status === 'ringing' && Date.now() - Date.parse(call.startedAt) > RING_MS) return;
  controller.observe(call);
}

export async function answer(video: boolean): Promise<void> {
  const { view } = state;
  if (view?.phase !== 'incoming' || !view.callId) return;
  answerWithVideo = video;
  if (!userId) {
    set({ isAnswering: true });
    sync();
    return;
  }
  const joining = controller.join({ callId: view.callId, conversationId: view.conversationId, video: view.isVideo }, video);
  set({ isAnswering: false });
  await joining;
}

const report = (error: unknown) => toast(error instanceof Error ? error.message : 'That didn’t work.', { alert: true });

export const start = (conversationId: string, video: boolean) => controller.start(conversationId, video).catch(report);

/** With the camera off: "Join" does not say that it films. */
export const join = (call: CallSummary) =>
  controller.join({ callId: call.id, conversationId: call.conversationId, video: call.video }, false).catch(report);

export const hangUp = () => (state.view?.phase === 'incoming' ? controller.decline() : controller.hangUp());

/** A refusal shows on the screen, with the way to the settings. */
export const toggleAudio = () => void controller.setAudio(!state.view?.audio).catch(() => {});

export async function toggleVideo() {
  const isStarting = !state.view?.video;
  await controller.setVideo(isStarting).catch(() => {});
  // Nobody holds a picture to the ear.
  if (state.view?.video && state.sound.current === 'earpiece') callService?.chooseRoute('speaker');
}

export async function flip() {
  await controller.switchCamera(cameraFacing() === 'user' ? 'environment' : 'user');
  set({ facing: cameraFacing() });
}

export const chooseSound = (type: AudioRouteType) => callService?.chooseRoute(type);

export function open() {
  set({ isOpen: true });
  syncEar();
}

export function minimize() {
  set({ isOpen: false });
  syncEar();
}

/** Called by a banner that takes the floating one's place. */
export function claimBanner() {
  set({ banners: state.banners + 1 });
  return () => set({ banners: state.banners - 1 });
}
