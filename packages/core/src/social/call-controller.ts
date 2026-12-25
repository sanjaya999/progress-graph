/**
 * The one call a device can be in: ringing, starting, talking, over. Screens read `view()` and press
 * the buttons; the platform adds sound, notifications and permissions around it.
 */
import { createCallSession } from './call-session';
import type { CallEnd, CallMedia, CallPlatform, CallSession, CallTrack, CameraChoice } from './call-session';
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
}

export interface CallRing {
  callId: string;
  conversationId: string;
  video: boolean;
}

export interface CallControllerDeps extends CallPlatform {
  bridge: CallBridge;
}

const RING_MS = SOCIAL_LIMITS.callRingSeconds * 1_000;
const FAREWELL_MS = 2_000;
const LEAVE_TRIES_MS = [2_000, 6_000, 20_000];
const MAX_HELD_SIGNALS = 300;
const NO_MEDIA: CallMedia = { audio: false, video: false, camera: null, isAudioOnly: false, peers: [] };

const statusOf = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
};

export function createCallController(deps: CallControllerDeps) {
  const { bridge } = deps;
  const listeners = new Set<() => void>();

  let userId: string | null = null;
  let current: Omit<CallView, keyof CallMedia> | null = null;
  let session: CallSession | null = null;
  let view: CallView | null = null;
  let isStrained = false;
  /** Changes with every call, so work for the last one knows it is late. */
  let turn = 0;
  let cancelTimer: (() => void) | null = null;
  /** Calls answered, declined or missed here. They do not ring again. */
  const settled = new Set<string>();
  /** What arrived between asking to join and being in the call. */
  let early: { signals: SignalEvent[]; calls: CallSummary[] } = { signals: [], calls: [] };

  function publish() {
    view = current && { ...(session?.view() ?? NO_MEDIA), ...current };
    listeners.forEach((listener) => listener());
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
    turn++;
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
    };
    publish();
    return turn;
  }

  function settle(callId: string | null) {
    if (!callId) return;
    settled.add(callId);
    if (settled.size > 50) settled.delete(settled.values().next().value!);
  }

  function close() {
    turn++;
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
    turn++;
    session = null;
    set({ phase: 'ended', end: reason, error });
    timer(FAREWELL_MS, close);
  }

  const isBusy = () => current !== null && current.phase !== 'ended' && current.phase !== 'incoming';
  const isIn = (call: CallSummary) => call.participants.some((person) => person.userId === userId);

  // -------------------------------------------------------------------------
  // Being called
  // -------------------------------------------------------------------------

  /** Rings for a call from someone else, unless it was already settled here or a call is on. */
  function ring(call: CallRing) {
    if (settled.has(call.callId) || isBusy() || current?.callId === call.callId) return;
    // The first of two callers keeps ringing.
    if (current?.phase === 'incoming') return;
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
    if (call.status === 'ended') settle(call.id);
    else if (call.status === 'ringing' && userId && call.startedBy !== userId && !isIn(call)) {
      ring({ callId: call.id, conversationId: call.conversationId, video: call.video });
    }
  }

  // -------------------------------------------------------------------------
  // Joining
  // -------------------------------------------------------------------------

  interface Opened {
    microphone: CallTrack | null;
    camera: CallTrack | null;
  }

  const discard = ({ microphone, camera }: Opened) => {
    if (microphone) deps.closeTrack(microphone);
    if (camera) deps.closeTrack(camera);
  };

  /** A refusal does not stop the call: they can still listen and watch. */
  async function openDevices(video: boolean): Promise<Opened> {
    // One after the other: two permission questions at once hide each other.
    const microphone = await deps.openMicrophone().catch(() => null);
    const camera = video ? await deps.openCamera(undefined, null).catch(() => null) : null;
    return { microphone, camera };
  }

  async function enter(mine: number, video: boolean, ask: (devices: Promise<unknown>) => Promise<CallSummary>): Promise<void> {
    const isLate = () => mine !== turn;
    const devices = openDevices(video);
    let call: CallSummary | null = null;
    try {
      const deviceId = await bridge.deviceId();
      call = await ask(devices);
      const opened = await devices;
      // The server only lends its relays to someone already in the call.
      const iceServers = isLate() ? [] : await bridge.iceServers().catch((): IceServer[] => []);
      if (isLate() || !current || !userId) {
        discard(opened);
        leave(call.id);
        return;
      }
      begin(call, deviceId, opened, iceServers);
      set({ isMicrophoneBlocked: !opened.microphone, isCameraBlocked: video && !opened.camera });
    } catch (error) {
      void devices.then(discard);
      if (call) leave(call.id);
      if (isLate()) return;
      const isGone = statusOf(error) === 409 && !(error as { code?: unknown }).code;
      if (isGone) finish('ended');
      else finish('failed', error instanceof Error ? error.message : 'Couldn’t start the call.');
    }
  }

  function begin(call: CallSummary, deviceId: string, opened: Opened, iceServers: IceServer[]) {
    const mine = turn;
    current = { ...current!, callId: call.id, isVideo: call.video, phase: 'calling' };
    settle(call.id);
    const next = createCallSession({
      ...platform,
      userId: userId!,
      deviceId,
      call,
      iceServers,
      microphone: opened.microphone,
      camera: opened.camera,
      send: (to, signal) => bridge.sendSignal({ ...to, conversationId: call.conversationId, callId: call.id }, signal),
      refresh: () => bridge.joinCall(call.id),
      onChange: () => {
        if (mine === turn && session) advance();
      },
      onEnd: (reason) => {
        if (mine !== turn) return;
        // An emptied group call still counts this person in it.
        if (reason !== 'declined' && reason !== 'elsewhere') leave(call.id);
        finish(reason);
      },
    });
    if (mine !== turn) return;
    session = next;
    next.setStrained(isStrained);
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

  /** The others see this person leave at once, so it is worth a few tries. */
  function leave(callId: string, attempt = 0) {
    bridge.leaveCall(callId).catch((error: unknown) => {
      const wait = LEAVE_TRIES_MS[attempt];
      const status = statusOf(error);
      // Refused: the call is already over.
      if (!wait || (status !== null && status >= 400 && status < 500 && status !== 429)) return;
      deps.schedule(wait, () => {
        const isBack = current?.callId === callId && current.phase !== 'ended';
        if (!isBack) leave(callId, attempt + 1);
      });
    });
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
      if (userId && session) session.end('left');
      if (userId) close();
      userId = next;
    },
    isBusy,
    observe,
    ring,
    stopRinging,

    /** Calls a conversation, or joins the call already running there. */
    async start(conversationId: string, video: boolean): Promise<void> {
      if (isBusy()) throw new Error('You’re already in a call.');
      if (!userId) throw new Error('Messages aren’t ready yet. Try again in a moment.');
      const mine = open('starting', { callId: null, conversationId, video });
      await enter(mine, video, async (devices) => {
        // Nobody's phone should ring while this one still asks for the microphone.
        await devices;
        if (mine !== turn) throw new Error('Cancelled');
        const call = await bridge.startCall(conversationId, video);
        return isIn(call) ? call : bridge.joinCall(call.id);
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
      await enter(mine, video, () => bridge.joinCall(call.callId));
    },

    decline() {
      if (current?.phase !== 'incoming') return;
      const { callId } = current;
      settle(callId);
      close();
      if (callId) bridge.declineCall(callId).catch(() => {});
    },

    hangUp() {
      if (!current) return;
      if (current.phase === 'ended') return close();
      if (session) return session.end('left');
      const { callId } = current;
      finish('left');
      if (callId) leave(callId);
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
    dispose() {
      session?.end('left');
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
  elsewhere: 'Answered on another device',
  lost: 'Connection lost',
  failed: 'Couldn’t connect',
};

/** The line under the name on a call screen. */
export function callLine(view: CallView, now: number): string {
  if (view.phase === 'incoming') return view.isVideo ? 'Video call' : 'Voice call';
  if (view.phase === 'starting') return 'Connecting';
  if (view.phase === 'calling') return 'Ringing';
  if (view.phase === 'ended') return view.error ?? END_LINES[view.end ?? 'ended'];
  if (!view.peers.some((peer) => peer.link === 'connected')) {
    return view.peers.some((peer) => peer.link === 'reconnecting') ? 'Reconnecting' : 'Connecting';
  }
  if (view.isAudioOnly) return 'Weak connection, sound only';
  const time = callTime(now - (view.answeredAt ?? now));
  return view.peers.some((peer) => peer.isWeak) ? `${time} · Weak connection` : time;
}
