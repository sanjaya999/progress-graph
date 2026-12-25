/**
 * The one call a device can be in: ringing, starting, talking, over. Screens read `view()` and press
 * the buttons; the platform adds sound, notifications and permissions around it.
 */
import { createCallSession } from './call-session';
import type { CallEnd, CallMedia, CallPlatform, CallSession, CallTrack, CameraChoice, PeerTrust } from './call-session';
import { SOCIAL_LIMITS } from './types';
import type { CallSignal, CallSummary, IceServer } from './types';

interface SignalEvent {
  conversationId: string;
  callId: string;
  fromUserId: string;
  fromDeviceId: string;
  signal: CallSignal;
}

/** The social engine's side of a call. The app and the website both have one. */
export interface CallBridge {
  deviceId(): Promise<string>;
  onEvent(listener: (event: { call: CallSummary }) => void): () => void;
  onSignal(listener: (event: SignalEvent) => void): () => void;
  onConnection(listener: (connected: boolean) => void): () => void;
  sendSignal(to: { conversationId: string; callId: string; userId: string; deviceId: string }, signal: CallSignal): Promise<void>;
  startCall(conversationId: string, video: boolean): Promise<CallSummary>;
  joinCall(callId: string): Promise<CallSummary>;
  /** Refreshes this device's place and never joins. Rejects when the server is out of reach. */
  stillHere(callId: string): Promise<'here' | 'moved' | 'ended'>;
  leaveCall(callId: string): Promise<void>;
  declineCall(callId: string): Promise<void>;
  iceServers(): Promise<IceServer[]>;
}

export interface CallView extends CallMedia {
  phase:
    /** Someone calls this person. */
    | 'incoming'
    /** Opening the microphone and asking the server. */
    | 'starting'
    /** Ringing at the others. */
    | 'calling'
    | 'active'
    /** Shown for a moment, with `end` saying why. */
    | 'ended';
  /** Null until the server has made the call. */
  callId: string | null;
  conversationId: string;
  /** Started as a video call. */
  isVideo: boolean;
  /** When the talking began on this device, for the timer. */
  answeredAt: number | null;
  end: CallEnd | null;
  /** What went wrong, ready to show. */
  error: string | null;
  /** Refused or missing, so the call goes on without it. */
  isMicrophoneBlocked: boolean;
  isCameraBlocked: boolean;
  /** Joined a video call with the camera off, so a button offers it. */
  isCameraOffered: boolean;
}

export interface CallRing {
  callId: string;
  conversationId: string;
  video: boolean;
  startedBy?: string;
}

export interface CallControllerDeps extends CallPlatform {
  bridge: CallBridge;
  /** Whether someone's key is the one this device first saw. */
  trust(conversationId: string, userId: string): PeerTrust;
  /** Reads the chats again. The call in them comes back through `observe`. */
  reread(): void;
  /** False for a muted chat or a blocked caller. The call still shows in its chat. */
  mayRing?(call: CallRing): boolean | Promise<boolean>;
}

const RING_MS = SOCIAL_LIMITS.callRingSeconds * 1_000;
const FAREWELL_MS = 2_000;
const LEAVE_TRIES_MS = [2_000, 6_000, 20_000];
const MAX_HELD_SIGNALS = 300;
const START_MS = 20_000;
const JOIN_MS = 8_000;
const RELAY_MS = 8_000;
/** How long signing out waits for the server to hear that this person left. */
const GOODBYE_MS = 2_000;
/** Someone just declined does not ring again at once. */
const HUSH_MS = 60_000;
/** A glance at another app should not stop the picture. */
const CAMERA_PAUSE_MS = 1_000;
const NO_MEDIA: CallMedia = { audio: false, video: false, camera: null, isAudioOnly: false, isHeld: false, peers: [] };

const statusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
};
/** The server said no, so trying again changes nothing. */
const isRefusal = (error: unknown) => {
  const status = statusOf(error);
  return status !== null && status >= 400 && status < 500 && status !== 429;
};

export function createCallController(deps: CallControllerDeps) {
  const { bridge } = deps;
  const listeners = new Set<() => void>();

  let userId: string | null = null;
  let current: Omit<CallView, keyof CallMedia> | null = null;
  let session: CallSession | null = null;
  let view: CallView | null = null;
  let isStrained = false;
  let isHeld = false;
  /** Changes with every call, so work for the last one knows it is late. */
  let turn = 0;
  /** The microphone and camera of a call that has not begun yet. */
  let pending: CallTrack[] = [];
  let cancelTimer: (() => void) | null = null;
  /** Calls answered, declined or missed here. They do not ring again. */
  const settled = new Set<string>();
  /** What arrived between asking to join and being in the call. */
  let early: { signals: SignalEvent[]; calls: CallSummary[] } = { signals: [], calls: [] };
  /** Who rings now, and until when those declined stay quiet. */
  let caller: string | null = null;
  const hushed = new Map<string, number>();
  /** The newest signals of one call, kept when this person leaves and joins it again. */
  let newest = { callId: '', signals: new Map<string, number>() };

  function publish() {
    view = current && { ...(session?.view() ?? NO_MEDIA), ...current };
    watchCamera();
    listeners.forEach((listener) => listener());
  }

  /** Whatever still opens or waits for an answer is late from here on, and the devices close at once. */
  function nextTurn(): number {
    turn++;
    const open = pending;
    pending = [];
    open.forEach(deps.closeTrack);
    isCameraPaused = false;
    return turn;
  }

  /** Gives up after `limitMs`. An answer that comes later goes to `undo`. */
  function within<T>(limitMs: number, request: Promise<T>, undo?: (answer: T) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      let isOver = false;
      const cancel = deps.schedule(limitMs, () => {
        isOver = true;
        reject(new Error('Couldn’t connect. Try again.'));
      });
      request.then(
        (answer) => {
          cancel();
          if (isOver) undo?.(answer);
          else resolve(answer);
        },
        (error: unknown) => {
          cancel();
          reject(error);
        },
      );
    });
  }

  // -------------------------------------------------------------------------
  // The camera while the app is out of sight
  // -------------------------------------------------------------------------

  let isOnScreen = true;
  let isCameraPaused = false;
  let cancelPause: (() => void) | null = null;

  /** Also catches a camera that opens after the person has left the app. */
  function watchCamera() {
    if (isOnScreen || isCameraPaused || cancelPause || !view?.video) return;
    cancelPause = deps.schedule(CAMERA_PAUSE_MS, () => {
      cancelPause = null;
      if (isOnScreen || !view?.video) return;
      isCameraPaused = true;
      void session?.setVideo(false);
    });
  }

  function set(change: Partial<NonNullable<typeof current>>) {
    if (!current) return;
    current = { ...current, ...change };
    publish();
  }

  function timer(delayMs: number, task: () => void) {
    cancelTimer?.();
    cancelTimer = deps.schedule(delayMs, () => {
      cancelTimer = null;
      task();
    });
  }

  function open(phase: CallView['phase'], ring: { callId: string | null; conversationId: string; video: boolean }) {
    const mine = nextTurn();
    cancelTimer?.();
    cancelTimer = null;
    early = { signals: [], calls: [] };
    current = {
      phase,
      callId: ring.callId,
      conversationId: ring.conversationId,
      isVideo: ring.video,
      answeredAt: null,
      end: null,
      error: null,
      isMicrophoneBlocked: false,
      isCameraBlocked: false,
      isCameraOffered: false,
    };
    publish();
    return mine;
  }

  function settle(callId: string | null) {
    if (!callId) return;
    settled.add(callId);
    if (settled.size > 50) settled.delete(settled.values().next().value!);
  }

  function close() {
    nextTurn();
    cancelTimer?.();
    cancelTimer = null;
    session = null;
    current = null;
    publish();
  }

  /** Says why it is over, then clears the screen. */
  function finish(reason: CallEnd, error: string | null = null) {
    if (!current || current.phase === 'ended') return;
    settle(current.callId);
    nextTurn();
    session = null;
    set({ phase: 'ended', end: reason, error });
    timer(FAREWELL_MS, close);
  }

  const isBusy = () => current !== null && current.phase !== 'ended' && current.phase !== 'incoming';
  const isIn = (call: CallSummary) => call.participants.some((person) => person.userId === userId);

  // -------------------------------------------------------------------------
  // Being called
  // -------------------------------------------------------------------------

  /** Settled here, from someone just declined, or in the way of another call. The first of two callers keeps ringing. */
  const isUnwanted = (call: CallRing) =>
    settled.has(call.callId) || isBusy() || current?.phase === 'incoming' || (hushed.get(call.startedBy ?? '') ?? 0) > deps.now();

  /** Their calls stay quiet for a minute. */
  function hush(person: string) {
    for (const [id, until] of hushed) if (until <= deps.now()) hushed.delete(id);
    hushed.set(person, deps.now() + HUSH_MS);
  }

  function ring(call: CallRing) {
    if (isUnwanted(call)) return;
    const answer = deps.mayRing?.(call) ?? true;
    if (answer === true) startRinging(call);
    else if (answer) void answer.then((isAllowed) => isAllowed && !isUnwanted(call) && startRinging(call), () => {});
  }

  function startRinging(call: CallRing) {
    caller = call.startedBy ?? null;
    open('incoming', call);
    timer(RING_MS, () => {
      settle(call.callId);
      close();
    });
  }

  function stopRinging(callId: string) {
    if (current?.phase !== 'incoming' || current.callId !== callId) return;
    settle(callId);
    close();
  }

  /** What the server says about any call this person could be in. */
  function observe(call: CallSummary) {
    if (current && current.callId === call.id && current.phase !== 'ended') {
      if (current.phase === 'incoming') {
        caller = call.startedBy;
        // Answered on another device, cancelled, or over.
        if (call.status === 'ended' || isIn(call)) stopRinging(call.id);
      } else if (session) {
        session.update(call);
      } else {
        early.calls.push(call);
      }
      return;
    }
    if (current?.phase === 'starting' && !current.callId) early.calls.push(call);
    if (call.status === 'ended' || isIn(call)) settle(call.id);
    else if (call.status === 'ringing' && userId && call.startedBy !== userId) {
      ring({ callId: call.id, conversationId: call.conversationId, video: call.video, startedBy: call.startedBy });
    }
  }

  // -------------------------------------------------------------------------
  // Joining
  // -------------------------------------------------------------------------

  interface Opened {
    microphone: CallTrack | null;
    camera: CallTrack | null;
  }

  /** A refusal does not stop the call: they can still listen and watch. */
  async function openDevices(mine: number, video: boolean): Promise<Opened> {
    const keep = async (opening: Promise<CallTrack>) => {
      const track = await opening.catch(() => null);
      if (track && mine !== turn) {
        deps.closeTrack(track);
        return null;
      }
      if (track) pending.push(track);
      return track;
    };
    // One after the other: two permission questions at once hide each other.
    const microphone = await keep(deps.openMicrophone());
    const camera = video && mine === turn ? await keep(deps.openCamera(undefined, null)) : null;
    return { microphone, camera };
  }

  /** `known` is the call's id when it is already running. */
  async function enter(mine: number, video: boolean, known: string | null, ask: (devices: Promise<unknown>) => Promise<CallSummary>): Promise<void> {
    const isLate = () => mine !== turn;
    const devices = openDevices(mine, video);
    let joined: string | null = null;
    try {
      const deviceId = await bridge.deviceId();
      const call = await ask(devices);
      joined = call.id;
      const opened = await devices;
      // The server only lends its relays to someone already in the call. Without them most calls still connect.
      const iceServers = isLate() ? [] : await within(RELAY_MS, bridge.iceServers()).catch((): IceServer[] => []);
      if (isLate() || !current || !userId) return void leave(call.id);
      begin(call, deviceId, opened, iceServers);
      set({ isMicrophoneBlocked: !opened.microphone, isCameraBlocked: video && !opened.camera, isCameraOffered: call.video && !video });
    } catch (error) {
      if (!isLate()) {
        const isGone = statusOf(error) === 409 && !(error as { code?: unknown }).code;
        if (isGone) finish('ended');
        else finish('failed', error instanceof Error ? error.message : 'Couldn’t start the call.');
        // The server may have let them in although its answer never came.
        joined ??= isRefusal(error) ? null : known;
      }
      if (joined) void leave(joined);
    }
  }

  const joinIt = (callId: string) => within(JOIN_MS, bridge.joinCall(callId), (call) => void leave(call.id));

  function begin(call: CallSummary, deviceId: string, opened: Opened, iceServers: IceServer[]) {
    const mine = turn;
    current = { ...current!, callId: call.id, isVideo: call.video, phase: 'calling' };
    settle(call.id);
    if (newest.callId !== call.id) newest = { callId: call.id, signals: new Map() };
    const next = createCallSession({
      ...platform,
      userId: userId!,
      deviceId,
      call,
      iceServers,
      microphone: opened.microphone,
      camera: opened.camera,
      send: (to, signal) => bridge.sendSignal({ ...to, conversationId: call.conversationId, callId: call.id }, signal),
      stillHere: () => bridge.stillHere(call.id),
      reread: deps.reread,
      trust: (person) => deps.trust(call.conversationId, person),
      newest: newest.signals,
      onChange: () => {
        if (mine === turn && session) advance();
      },
      onEnd: (reason) => {
        if (mine !== turn) return;
        finish(reason);
        // An emptied group call still counts this person in it.
        if (reason !== 'declined' && reason !== 'elsewhere') void leave(call.id);
      },
    });
    if (mine !== turn) return;
    // The session closes them from here on.
    pending = [];
    session = next;
    next.setStrained(isStrained);
    next.setHeld(isHeld);
    early.calls.filter(({ id }) => id === call.id).forEach(next.update);
    early.signals.forEach(({ fromUserId, fromDeviceId, callId, signal }) => next.receive({ userId: fromUserId, deviceId: fromDeviceId, callId }, signal));
    early = { signals: [], calls: [] };
    if (mine !== turn) return;
    if (!next.isAnswered()) timer(RING_MS, () => next.end('unanswered'));
    advance();
  }

  function advance() {
    if (current?.phase === 'calling' && session?.isAnswered()) {
      cancelTimer?.();
      cancelTimer = null;
      current = { ...current, phase: 'active', answeredAt: deps.now() };
    }
    publish();
  }

  let leaving: Promise<void> = Promise.resolve();

  /** The others see this person leave at once, so it is worth a few tries. Resolves after the first. */
  function leave(callId: string, attempt = 0): Promise<void> {
    const isBack = current?.callId === callId && current.phase !== 'ended';
    if (isBack) return Promise.resolve();
    leaving = bridge.leaveCall(callId).catch((error: unknown) => {
      const wait = LEAVE_TRIES_MS[attempt];
      // Refused: the call is already over.
      if (wait && !isRefusal(error)) deps.schedule(wait, () => void leave(callId, attempt + 1));
    });
    return leaving;
  }

  function stopCall() {
    if (session) return session.end('left');
    if (!current) return;
    const { callId } = current;
    finish('left');
    if (callId) void leave(callId);
  }

  const { connect, createStream, openMicrophone, openCamera, closeTrack, schedule, now } = deps;
  const platform: CallPlatform = { connect, createStream, openMicrophone, openCamera, closeTrack, schedule, now };

  const stops = [
    bridge.onEvent(({ call }) => observe(call)),
    bridge.onSignal((event) => {
      if (session) {
        const { fromUserId, fromDeviceId, callId, signal } = event;
        session.receive({ userId: fromUserId, deviceId: fromDeviceId, callId }, signal);
      } else if (current?.phase === 'starting' && early.signals.length < MAX_HELD_SIGNALS) {
        early.signals.push(event);
      }
    }),
    bridge.onConnection((isConnected) => session?.setOnline(isConnected)),
  ];

  return {
    view: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Null when signed out, which ends any call. */
    setUser(next: string | null) {
      if (next === userId) return;
      if (userId && isBusy()) stopCall();
      if (userId) close();
      userId = next;
    },
    isBusy,
    observe,
    ring,
    stopRinging,
    hush,

    /** Calls a conversation, or joins the call already running there. */
    async start(conversationId: string, video: boolean): Promise<void> {
      if (isBusy()) throw new Error('You’re already in a call.');
      if (!userId) throw new Error('Messages aren’t ready yet. Try again in a moment.');
      const mine = open('starting', { callId: null, conversationId, video });
      await enter(mine, video, null, async (devices) => {
        // Nobody's phone should ring while this one still asks for the microphone.
        await devices;
        if (mine !== turn) throw new Error('Cancelled');
        const call = await within(START_MS, bridge.startCall(conversationId, video), (late) => void leave(late.id));
        return isIn(call) || mine !== turn ? call : joinIt(call.id);
      });
    },

    /** Answers a ringing call or joins a running one. */
    async join(call: CallRing, video = call.video): Promise<void> {
      if (isBusy()) {
        if (current?.callId === call.callId) return;
        throw new Error('You’re already in a call.');
      }
      if (!userId) throw new Error('Messages aren’t ready yet. Try again in a moment.');
      const mine = open('starting', call);
      settle(call.callId);
      await enter(mine, video, call.callId, () => joinIt(call.callId));
    },

    decline() {
      if (current?.phase !== 'incoming') return;
      const { callId } = current;
      if (caller) hush(caller);
      settle(callId);
      close();
      if (callId) bridge.declineCall(callId).catch(() => {});
    },

    hangUp() {
      if (current?.phase === 'ended') close();
      else stopCall();
    },

    /**
     * Ends any call and waits until the server knows, two seconds at most. The microphone and camera
     * close at once. For signing out and restarting, after which nothing could say it any more.
     */
    async leaveNow(): Promise<void> {
      if (isBusy()) stopCall();
      close();
      await within(GOODBYE_MS, leaving).catch(() => {});
    },

    /** Rejects when the microphone is refused. */
    async setAudio(on: boolean) {
      await session?.setAudio(on).then(
        () => on && set({ isMicrophoneBlocked: false }),
        (error: unknown) => {
          set({ isMicrophoneBlocked: true });
          throw error;
        },
      );
    },
    /** Rejects when the camera is refused. */
    async setVideo(on: boolean, choice?: CameraChoice) {
      isCameraPaused = false;
      set({ isCameraOffered: false });
      await session?.setVideo(on, choice).then(
        () => on && set({ isCameraBlocked: false }),
        (error: unknown) => {
          set({ isCameraBlocked: true });
          throw error;
        },
      );
    },
    switchCamera: async (choice: CameraChoice) => session?.switchCamera(choice),
    switchMicrophone: async () => session?.switchMicrophone(),
    setStrained(on: boolean) {
      isStrained = on;
      session?.setStrained(on);
    },
    /** A phone call began or ended. Until it ends, this call sends and plays nothing. */
    setHeld(on: boolean) {
      isHeld = on;
      session?.setHeld(on);
    },
    /** Out of sight, the camera stops after a moment and returns with the app. */
    setOnScreen(on: boolean) {
      isOnScreen = on;
      cancelPause?.();
      cancelPause = null;
      if (on && isCameraPaused) {
        isCameraPaused = false;
        session?.setVideo(true).catch(() => {});
      }
      watchCamera();
    },
    dispose() {
      if (isBusy()) stopCall();
      close();
      stops.forEach((stop) => stop());
      cancelTimer?.();
    },
  };
}

export type CallController = ReturnType<typeof createCallController>;

/** "4:07", or "1:02:09" from an hour on. */
export function callTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}

const END_LINES: Record<CallEnd, string> = {
  left: 'Call ended',
  ended: 'Call ended',
  declined: 'Declined',
  unanswered: 'No answer',
  elsewhere: 'On another device',
  lost: 'Connection lost',
  failed: 'Couldn’t connect',
};

/** The line under the name on a call screen. */
export function callLine(view: CallView, now: number): string {
  if (view.phase === 'incoming') return view.isVideo ? 'Video call' : 'Voice call';
  if (view.phase === 'starting') return 'Connecting';
  if (view.phase === 'calling') return 'Ringing';
  if (view.phase === 'ended') return view.error ?? END_LINES[view.end ?? 'ended'];
  if (view.isHeld) return 'On hold';
  if (view.peers.length && view.peers.every((peer) => peer.trust === 'changed')) return 'Security code changed';
  if (!view.peers.some((peer) => peer.link === 'connected')) {
    return view.peers.some((peer) => peer.link === 'reconnecting') ? 'Reconnecting' : 'Connecting';
  }
  if (view.isAudioOnly) return 'Weak connection, sound only';
  const time = callTime(now - (view.answeredAt ?? now));
  return view.peers.some((peer) => peer.isWeak) ? `${time} · Weak connection` : time;
}
