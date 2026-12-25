/**
 * One call from one device: a direct, encrypted connection to every other person in it. It knows
 * nothing of a browser or a phone; both pass in WebRTC, the camera and the way to send signals.
 *
 * Each pair negotiates on its own ("perfect negotiation"): when both offer at once, the larger user
 * id gives way. Work on one connection runs strictly in order, so no step sees another half done.
 */
import { SOCIAL_LIMITS } from './types';
import type { CallParticipant, CallSignal, CallSummary, IceServer } from './types';

// ---------------------------------------------------------------------------
// What the platform provides
// ---------------------------------------------------------------------------

export interface CallTrack {
  readonly id: string;
  readonly kind: string;
  enabled: boolean;
}

export interface CallStream {
  readonly id: string;
}

interface SendEncoding {
  active?: boolean;
  maxBitrate?: number | null;
  maxFramerate?: number | null;
  scaleResolutionDownBy?: number | null;
}

export interface CallSender {
  replaceTrack(track: CallTrack | null): Promise<void>;
  getParameters(): { encodings?: SendEncoding[]; degradationPreference?: string | null };
  setParameters(parameters: ReturnType<CallSender['getParameters']>): Promise<unknown>;
}

interface Description {
  type: string | null;
  sdp?: string;
}

/** The part of `RTCPeerConnection` a call uses. Browsers and react-native-webrtc both have it. */
export interface CallConnection {
  readonly connectionState: string;
  readonly localDescription: Description | null;
  onnegotiationneeded: (() => void) | null;
  onicecandidate: ((event: { candidate: IceCandidate | null }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  ontrack: ((event: { track: CallTrack; streams: readonly CallStream[] }) => void) | null;
  addTrack(track: CallTrack, stream: CallStream): CallSender;
  addTransceiver(kind: 'audio', init: { direction: 'recvonly' }): unknown;
  setLocalDescription(description?: { type: 'rollback'; sdp: string }): Promise<void>;
  setRemoteDescription(description: { type: 'offer' | 'answer'; sdp: string }): Promise<void>;
  addIceCandidate(candidate: IceCandidate): Promise<void>;
  restartIce(): void;
  getStats(): Promise<{ forEach(callback: (report: unknown) => void): void }>;
  close(): void;
}

interface IceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

/** Which camera to open; the platform decides what it means. `undefined` keeps the last choice. */
export type CameraChoice = string | undefined;

export interface CallPlatform {
  connect(iceServers: IceServer[]): CallConnection;
  /** An empty stream. It only groups one person's tracks for the others. */
  createStream(): CallStream;
  /** Rejects when it is refused or missing. */
  openMicrophone(): Promise<CallTrack>;
  /** May answer with `current` itself after pointing it at another camera. */
  openCamera(choice: CameraChoice, current: CallTrack | null): Promise<CallTrack>;
  /** Stops capturing and frees the device. */
  closeTrack(track: CallTrack): void;
  /** Runs `task` once after `delayMs`. Returns a cancel function. */
  schedule(delayMs: number, task: () => void): () => void;
  now(): number;
}

// ---------------------------------------------------------------------------
// What a screen sees
// ---------------------------------------------------------------------------

export interface CallPeer {
  userId: string;
  deviceId: string;
  /** Their sound and picture. */
  stream: CallStream | null;
  /** Changes when a picture starts, so a view can attach again. */
  videoTrackId: string | null;
  audio: boolean;
  video: boolean;
  speaking: boolean;
  link: 'connecting' | 'connected' | 'reconnecting';
  isWeak: boolean;
}

export interface CallMedia {
  audio: boolean;
  video: boolean;
  /** The camera's track while it is on. */
  camera: CallTrack | null;
  /** The connection cannot carry the picture, so only sound is sent for now. */
  isAudioOnly: boolean;
  peers: CallPeer[];
}

export type CallEnd =
  /** This person hung up. */
  | 'left'
  /** The others did, or the server closed it. */
  | 'ended'
  | 'declined'
  | 'unanswered'
  /** Joined from another of this person's devices. */
  | 'elsewhere'
  /** No connection to anyone for too long. */
  | 'lost'
  | 'failed';

// ---------------------------------------------------------------------------
// Quality
// ---------------------------------------------------------------------------

/** From the best picture to the smallest. The camera captures 1280×720; the encoder scales it down. */
const VIDEO_STEPS = [
  { scale: 1, bitrate: 2_500_000, framerate: 30 },
  { scale: 1.5, bitrate: 1_000_000, framerate: 30 },
  { scale: 2, bitrate: 500_000, framerate: 24 },
  { scale: 3, bitrate: 250_000, framerate: 15 },
] as const;

/** 720p for two people, 480p for three, 360p for more. A hot phone or battery saver takes one step less. */
export function videoStep(people: number, isStrained: boolean) {
  const step = people <= 2 ? 0 : people === 3 ? 1 : 2;
  return VIDEO_STEPS[step + (isStrained ? 1 : 0)];
}

const AUDIO_BITRATE = 32_000;

/** Asks the other side for speech at about 32 kbps, with repair of lost packets and nothing in silence. */
export function tuneOpus(sdp: string): string {
  const payload = /^a=rtpmap:(\d+) opus\/48000/im.exec(sdp)?.[1];
  if (!payload) return sdp;
  const wanted: Record<string, string> = { useinbandfec: '1', usedtx: '1', maxaveragebitrate: String(AUDIO_BITRATE) };
  const line = new RegExp(`^a=fmtp:${payload} ([^\\r\\n]*)`, 'm');
  const current = line.exec(sdp)?.[1];
  const settings = new Map(
    (current ?? 'minptime=10').split(';').map((entry) => {
      const [name, value = ''] = entry.trim().split('=');
      return [name, value] as const;
    }),
  );
  for (const [name, value] of Object.entries(wanted)) settings.set(name, value);
  const next = `a=fmtp:${payload} ${[...settings].filter(([name]) => name).map(([name, value]) => (value ? `${name}=${value}` : name)).join(';')}`;
  if (current !== undefined) return sdp.replace(line, () => next);
  return sdp.replace(new RegExp(`^a=rtpmap:${payload} [^\\r\\n]*`, 'm'), (map) => `${map}\r\n${next}`);
}

/** Every connection names itself in its descriptions, which shows when the other side began a new one. */
const originOf = (sdp: string) => /^o=\S+ (\S+)/m.exec(sdp)?.[1] ?? null;

interface Reading {
  roundTrip: number;
  /** Bits a second the network has room for; null before it is known. */
  room: number | null;
  /** Share of this device's packets that got lost. */
  loss: number;
  energy: number;
  duration: number;
}

function readStats(stats: { forEach(callback: (report: unknown) => void): void }): Reading {
  const reading: Reading = { roundTrip: 0, room: null, loss: 0, energy: 0, duration: 0 };
  stats.forEach((value) => {
    // react-native-webrtc returns map entries, browsers the reports themselves.
    const report = (Array.isArray(value) ? value[1] : value) as Record<string, unknown> | null;
    if (!report) return;
    const number = (name: string) => (typeof report[name] === 'number' ? (report[name] as number) : 0);
    if (report.type === 'candidate-pair' && report.state === 'succeeded' && (report.nominated || report.selected)) {
      reading.roundTrip = Math.max(reading.roundTrip, number('currentRoundTripTime'));
      if (typeof report.availableOutgoingBitrate === 'number') reading.room = Math.max(reading.room ?? 0, report.availableOutgoingBitrate);
    } else if (report.type === 'remote-inbound-rtp') {
      reading.loss = Math.max(reading.loss, number('fractionLost'));
    } else if (report.type === 'inbound-rtp' && report.kind === 'audio') {
      reading.energy += number('totalAudioEnergy');
      reading.duration = Math.max(reading.duration, number('totalSamplesDuration'));
    }
  });
  return reading;
}

const STATS_MS = 1_000;
/** Louder than a quiet room, as the root mean square of the sound. */
const SPEAKING_LEVEL = 0.015;
const WEAK_ROUND_TRIP = 0.5;
const WEAK_LOSS = 0.08;
/** Below this, 360p breaks up and takes the sound with it. */
const VIDEO_FLOOR = 120_000;
const VIDEO_LOSS = 0.25;
/** Seconds in a row before the picture is dropped, so a short dip does not. */
const VIDEO_PATIENCE = 5;
/** A new connection starts low and climbs. */
const SETTLE_MS = 8_000;
const VIDEO_RETRY_MS = 15_000;
const VIDEO_RETRY_MAX_MS = 120_000;

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

/** The one who gives way also lets the other offer first. This is for when that offer never comes. */
const FIRST_OFFER_MS = 3_000;
/** An offer without an answer may have been lost on the way. */
const RESEND_MS = 5_000;
/** Connections often come back by themselves. */
const DISCONNECTED_MS = 3_000;
const RESTART_MS = 8_000;
const LOST_MS = 45_000;
const REFRESH_GAP_MS = 5_000;
/** The server drops a device it has not heard from for three minutes. */
const HEARTBEAT_MS = 60_000;
const HEARTBEAT_RETRY_MS = 15_000;
/** The server's word that someone joined may arrive after their first signal. */
const STRANGER_MS = 1_500;
const STRANGER_KEEP_MS = 15_000;
/** News from before a move to this device may still arrive. */
const MOVED_MS = 3_000;
const MAX_HELD = 100;

export interface CallSessionDeps extends CallPlatform {
  userId: string;
  deviceId: string;
  /** The server's answer to starting or joining. */
  call: CallSummary;
  iceServers: IceServer[];
  microphone: CallTrack | null;
  camera: CallTrack | null;
  /** Rejects when it could not be sent. */
  send(to: CallParticipant, signal: CallSignal): Promise<void>;
  /** Tells the server this device is still in the call and reads who else is. Rejects when it is over. */
  refresh(): Promise<CallSummary>;
  onChange(): void;
  /** Called once, after everything is closed. */
  onEnd(reason: CallEnd): void;
}

export function createCallSession(deps: CallSessionDeps) {
  const { userId, deviceId } = deps;
  const callId = deps.call.id;
  const joinedAt = deps.now();
  const localStream = deps.createStream();

  let isOver = false;
  let isAnswered = deps.call.status === 'active';
  let isOnline = true;
  let isStrained = false;
  let microphone = deps.microphone;
  let camera = deps.camera;
  let hasSeenPeer = false;

  const peers = new Map<string, Peer>();
  const timers = new Set<() => void>();
  /** Signals that could not leave yet, in order. */
  let unsent: Array<{ peer: Peer; signal: CallSignal }> = [];
  /** Signals from people the server has not named yet. */
  const strangers = new Map<string, { signals: CallSignal[]; at: number }>();

  /** Runs once unless cancelled or the call ends first. */
  function after(delayMs: number, task: () => void): () => void {
    const cancel = () => {
      timers.delete(cancel);
      stop();
    };
    const stop = deps.schedule(delayMs, () => {
      timers.delete(cancel);
      if (!isOver) task();
    });
    timers.add(cancel);
    return cancel;
  }

  const changed = () => {
    if (!isOver) deps.onChange();
  };

  // -------------------------------------------------------------------------
  // Sending signals
  // -------------------------------------------------------------------------

  let isFlushing = false;

  function transmit(peer: Peer, signal: CallSignal) {
    if (isOver || peer.isClosed()) return;
    if (!isOnline || unsent.length) {
      hold(peer, signal);
      return;
    }
    deps.send(peer.who, signal).catch(() => hold(peer, signal));
  }

  function hold(peer: Peer, signal: CallSignal) {
    if (isOver) return;
    if (unsent.length < MAX_HELD * 5) unsent.push({ peer, signal });
    if (isOnline && !isFlushing) {
      isFlushing = true;
      after(2_000, flush);
    }
  }

  function flush() {
    isFlushing = false;
    if (!isOnline) return;
    const waiting = unsent;
    unsent = [];
    for (const { peer, signal } of waiting) transmit(peer, signal);
  }

  // -------------------------------------------------------------------------
  // One other person
  // -------------------------------------------------------------------------

  interface Peer {
    who: CallParticipant;
    view(): CallPeer;
    isClosed(): boolean;
    isConnected(): boolean;
    isAudioOnly(): boolean;
    receive(signal: CallSignal): void;
    /** Points the connection at a new track, or at none. */
    attach(kind: 'audio' | 'video', track: CallTrack | null): void;
    tell(): void;
    tune(): void;
    measure(): void;
    /** Finds a new way through the network. */
    restart(): void;
    close(): void;
  }

  function createPeer(who: CallParticipant): Peer {
    const isPolite = userId > who.userId;
    const timersHere = new Set<() => void>();
    let isClosed = false;
    let connection: CallConnection;
    let senders: { audio?: CallSender; video?: CallSender } = {};
    /** This side's offer is out and has no answer yet. */
    let hasOffered = false;
    /** Their offer lost to this side's, so its candidates mean nothing. */
    let isIgnoring = false;
    let isWaiting = isPolite;
    /** The connection their descriptions come from. */
    let origin: string | null = null;
    let hasRemote = false;
    let candidates: IceCandidate[] = [];
    let tasks: Promise<void> = Promise.resolve();
    let cancelResend: (() => void) | null = null;
    let cancelRestart: (() => void) | null = null;

    let link: CallPeer['link'] = 'connecting';
    let connectedAt = 0;
    let stream: CallStream | null = null;
    let videoTrackId: string | null = null;
    let remote = { audio: true, video: false };
    let isSpeaking = false;
    let isWeak = false;

    let last: Reading | null = null;
    let badSeconds = 0;
    let weakSeconds = 0;
    let isAudioOnly = false;
    let retryMs = VIDEO_RETRY_MS;

    const later = (delayMs: number, task: () => void) => {
      const cancel = after(delayMs, () => {
        timersHere.delete(cancel);
        if (!isClosed) task();
      });
      timersHere.add(cancel);
      return () => {
        timersHere.delete(cancel);
        cancel();
      };
    };

    /** One step at a time. A failed step leaves the connection as it was, and the timers try again. */
    function run(step: () => Promise<void>) {
      tasks = tasks.then(() => (isClosed ? undefined : step())).catch(() => {});
    }

    function open() {
      const next = deps.connect(deps.iceServers);
      const isCurrent = () => next === connection && !isClosed;
      connection = next;
      senders = {};
      hasOffered = isIgnoring = hasRemote = false;
      origin = null;
      candidates = [];
      last = null;
      cancelResend?.();

      next.onnegotiationneeded = () => {
        if (isCurrent()) negotiate();
      };
      // Behind the step that made it: a candidate that overtook its description would be dropped.
      next.onicecandidate = ({ candidate }) =>
        run(async () => {
          if (!isCurrent() || !candidate?.candidate) return;
          const { candidate: line, sdpMid = null, sdpMLineIndex = null } = candidate;
          transmit(peer, { type: 'candidate', candidate: { candidate: line, sdpMid, sdpMLineIndex } });
        });
      next.ontrack = ({ track, streams }) => {
        if (!isCurrent()) return;
        stream = streams[0] ?? stream;
        if (track.kind === 'video') videoTrackId = track.id;
        changed();
      };
      next.onconnectionstatechange = () => {
        if (isCurrent()) onState(next.connectionState);
      };

      if (microphone) senders.audio = next.addTrack(microphone, localStream);
      if (camera) senders.video = next.addTrack(camera, localStream);
      if (!isWaiting) prepareToListen();
    }

    /** Someone without a microphone still has to offer to listen. */
    function prepareToListen() {
      if (!senders.audio) connection.addTransceiver('audio', { direction: 'recvonly' });
    }

    function reopen() {
      const old = connection;
      old.onnegotiationneeded = old.onicecandidate = old.onconnectionstatechange = old.ontrack = null;
      stream = null;
      videoTrackId = null;
      link = 'connecting';
      open();
      old.close();
    }

    // Negotiation ------------------------------------------------------------

    function negotiate() {
      run(async () => {
        if (hasOffered || isWaiting) return;
        const current = connection;
        await current.setLocalDescription();
        if (current !== connection || current.localDescription?.type !== 'offer') return;
        hasOffered = true;
        sendDescription();
        resendLater();
      });
    }

    function sendDescription() {
      const { type, sdp } = connection.localDescription ?? {};
      if ((type !== 'offer' && type !== 'answer') || !sdp) return;
      transmit(peer, { type: 'description', description: { type, sdp: tuneOpus(sdp) } });
    }

    function resendLater() {
      cancelResend?.();
      cancelResend = later(RESEND_MS, () =>
        run(async () => {
          if (!hasOffered) return;
          if (isOnline) sendDescription();
          resendLater();
        }),
      );
    }

    async function accept(type: 'offer' | 'answer', sdp: string) {
      const from = originOf(sdp);
      const isNew = origin !== null && from !== origin;
      if (type === 'answer') {
        // A second answer to one offer, or one that comes too late.
        if (!hasOffered) return;
        if (isNew) {
          // They began again and answered an offer meant for their old connection.
          isWaiting = false;
          reopen();
          return;
        }
        await connection.setRemoteDescription({ type, sdp });
        hasOffered = isIgnoring = false;
        cancelResend?.();
      } else {
        isIgnoring = hasOffered && !isPolite;
        if (isIgnoring) return;
        if (isNew) reopen();
        if (hasOffered) {
          await connection.setLocalDescription({ type: 'rollback', sdp: '' });
          hasOffered = false;
          cancelResend?.();
        }
        await connection.setRemoteDescription({ type, sdp });
        isWaiting = false;
      }
      origin = from;
      hasRemote = true;
      const early = candidates;
      candidates = [];
      if (type === 'offer') {
        await connection.setLocalDescription();
        sendDescription();
      }
      for (const candidate of early) await connection.addIceCandidate(candidate).catch(() => {});
      await applyQuality();
    }

    function receive(signal: CallSignal) {
      if (signal.type === 'media') {
        remote = { audio: signal.audio, video: signal.video };
        changed();
      } else if (signal.type === 'description') {
        const { type, sdp } = signal.description;
        if (type === 'offer' || type === 'answer') run(() => accept(type, sdp));
      } else if (signal.candidate) {
        const { candidate } = signal;
        run(async () => {
          if (isIgnoring) return;
          if (hasRemote) await connection.addIceCandidate(candidate);
          else if (candidates.length < MAX_HELD) candidates.push(candidate);
        });
      }
    }

    // The network -------------------------------------------------------------

    function onState(state: string) {
      if (state === 'connected') {
        cancelRestart?.();
        link = 'connected';
        connectedAt = deps.now();
        // They may have missed it while the connection was down.
        tell();
        tune();
      } else if (state === 'disconnected' || state === 'failed') {
        if (link === 'connected') link = 'reconnecting';
        isSpeaking = false;
        restartIn(state === 'failed' ? 0 : DISCONNECTED_MS);
      }
      watchConnection();
      changed();
    }

    function restartIn(delayMs: number) {
      cancelRestart?.();
      cancelRestart = later(delayMs, () => {
        if (connection.connectionState === 'connected') return;
        restart();
        // They may be gone, and this device may have missed it.
        refresh();
        restartIn(RESTART_MS);
      });
    }

    function restart() {
      run(async () => {
        if (hasOffered) sendDescription();
        else if (hasRemote) connection.restartIce();
      });
    }

    // Media -------------------------------------------------------------------

    function attach(kind: 'audio' | 'video', track: CallTrack | null) {
      run(async () => {
        const sender = senders[kind];
        if (sender) await sender.replaceTrack(track);
        else if (track) senders[kind] = connection.addTrack(track, localStream);
        if (kind === 'video') {
          isAudioOnly = false;
          weakSeconds = 0;
        }
        await applyQuality();
      });
    }

    const tell = () => transmit(peer, { type: 'media', audio: isAudioOn(), video: camera !== null && !isAudioOnly });

    const tune = () => run(applyQuality);

    async function applyQuality() {
      const { scale, bitrate, framerate } = videoStep(peers.size + 1, isStrained);
      const wanted: Array<[CallSender | undefined, SendEncoding]> = [
        [senders.audio, { maxBitrate: AUDIO_BITRATE }],
        [senders.video, { active: !isAudioOnly, maxBitrate: bitrate, maxFramerate: framerate, scaleResolutionDownBy: scale }],
      ];
      for (const [sender, encoding] of wanted) {
        if (!sender) continue;
        try {
          const parameters = sender.getParameters();
          // Empty until the first answer; it is applied again then.
          if (!parameters.encodings?.length) continue;
          Object.assign(parameters.encodings[0], encoding);
          if (sender === senders.video) parameters.degradationPreference = 'balanced';
          await sender.setParameters(parameters);
        } catch {
          // The defaults still work.
        }
      }
    }

    function measure() {
      if (link !== 'connected') return;
      const current = connection;
      current.getStats().then(
        (stats) => {
          if (isClosed || current !== connection) return;
          const reading = readStats(stats);
          const seconds = last ? reading.duration - last.duration : 0;
          const wasSpeaking = isSpeaking;
          const wasWeak = isWeak;
          isSpeaking = last !== null && seconds > 0 && Math.sqrt(Math.max(0, reading.energy - last.energy) / seconds) > SPEAKING_LEVEL;
          last = reading;
          const isBad = reading.roundTrip > WEAK_ROUND_TRIP || reading.loss > WEAK_LOSS;
          badSeconds = isBad ? badSeconds + 1 : 0;
          isWeak = badSeconds >= 2;
          watchVideo(reading);
          if (isSpeaking !== wasSpeaking || isWeak !== wasWeak) changed();
        },
        () => {},
      );
    }

    /** Sound comes first: without room for both, the picture stops and is tried again later. */
    function watchVideo({ room, loss }: Reading) {
      if (!camera || isAudioOnly || deps.now() - connectedAt < SETTLE_MS) {
        weakSeconds = 0;
        return;
      }
      weakSeconds = (room !== null && room < VIDEO_FLOOR) || loss > VIDEO_LOSS ? weakSeconds + 1 : 0;
      if (weakSeconds < VIDEO_PATIENCE) return;
      setAudioOnly(true);
      later(retryMs, () => {
        if (isAudioOnly) setAudioOnly(false);
        connectedAt = deps.now();
      });
      retryMs = Math.min(retryMs * 2, VIDEO_RETRY_MAX_MS);
    }

    function setAudioOnly(on: boolean) {
      isAudioOnly = on;
      weakSeconds = 0;
      tune();
      tell();
      changed();
    }

    const peer: Peer = {
      who,
      view: () => ({
        ...who,
        stream,
        videoTrackId,
        audio: remote.audio,
        video: remote.video && videoTrackId !== null,
        speaking: isSpeaking && remote.audio,
        link,
        isWeak,
      }),
      isClosed: () => isClosed,
      isConnected: () => link === 'connected',
      isAudioOnly: () => isAudioOnly,
      receive,
      attach,
      tell,
      tune,
      measure,
      restart,
      close() {
        isClosed = true;
        timersHere.forEach((cancel) => cancel());
        timersHere.clear();
        connection.onnegotiationneeded = connection.onicecandidate = connection.onconnectionstatechange = connection.ontrack = null;
        connection.close();
      },
    };

    open();
    tell();
    if (isWaiting) {
      later(FIRST_OFFER_MS, () => {
        if (!isWaiting) return;
        isWaiting = false;
        prepareToListen();
        negotiate();
      });
    }
    return peer;
  }

  // -------------------------------------------------------------------------
  // Who is in the call
  // -------------------------------------------------------------------------

  const keyOf = (who: CallParticipant) => `${who.userId}:${who.deviceId}`;

  function update(call: CallSummary) {
    if (isOver || call.id !== callId) return;
    if (call.status === 'ended') return end(isAnswered ? 'ended' : 'declined');
    // An old event that came late.
    if (call.status === 'ringing' && isAnswered) return;
    isAnswered = call.status === 'active';

    const mine = call.participants.find((person) => person.userId === userId);
    if (mine && mine.deviceId !== deviceId) {
      if (deps.now() - joinedAt > MOVED_MS) end('elsewhere');
      return;
    }
    const current = new Map(
      call.participants
        .filter((person) => person.userId !== userId)
        .slice(0, SOCIAL_LIMITS.callMembers - 1)
        .map(({ userId: id, deviceId: device }) => [keyOf({ userId: id, deviceId: device }), { userId: id, deviceId: device }]),
    );
    let hasChanged = false;
    for (const [key, peer] of peers) {
      if (current.has(key)) continue;
      peers.delete(key);
      peer.close();
      hasChanged = true;
    }
    for (const [key, who] of current) {
      if (peers.has(key)) continue;
      const peer = createPeer(who);
      peers.set(key, peer);
      hasSeenPeer = hasChanged = true;
      strangers.get(key)?.signals.forEach(peer.receive);
      strangers.delete(key);
    }
    if (hasChanged) {
      peers.forEach((peer) => peer.tune());
      watchConnection();
      if (hasSeenPeer && peers.size === 0) return end('ended');
    }
    changed();
  }

  let refreshedAt = -Infinity;
  let isRefreshing = false;

  /** Answers whether the server was reached. */
  async function ask(): Promise<boolean> {
    if (isRefreshing) return true;
    isRefreshing = true;
    refreshedAt = deps.now();
    try {
      update(await deps.refresh());
      return true;
    } catch (error) {
      // Refused, not unreachable: this call no longer exists.
      const status = (error as { status?: unknown } | null)?.status;
      if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) end('ended');
      return false;
    } finally {
      isRefreshing = false;
    }
  }

  /** Reads the list of people again, at most every few seconds. */
  function refresh() {
    if (!isOver && isOnline && deps.now() - refreshedAt >= REFRESH_GAP_MS) void ask();
  }

  /** Runs without the live socket too: that one closes and returns during a long call. */
  const beat = async () => {
    const isHeard = await ask();
    if (!isOver) after(isHeard ? HEARTBEAT_MS : HEARTBEAT_RETRY_MS, () => void beat());
  };

  function receive(from: CallParticipant & { callId: string }, signal: CallSignal) {
    if (isOver || from.callId !== callId || from.userId === userId) return;
    const key = keyOf(from);
    const peer = peers.get(key);
    if (peer) return peer.receive(signal);

    // Not in the call as far as this device knows. Nothing they send reaches a connection unless
    // the server confirms them.
    for (const [other, held] of strangers) if (deps.now() - held.at > STRANGER_KEEP_MS) strangers.delete(other);
    let held = strangers.get(key);
    if (!held) {
      if (strangers.size >= SOCIAL_LIMITS.callMembers) return;
      held = { signals: [], at: deps.now() };
      strangers.set(key, held);
      after(STRANGER_MS, () => {
        if (strangers.has(key)) refresh();
      });
    }
    if (held.signals.length < MAX_HELD) held.signals.push(signal);
  }

  let cancelLost: (() => void) | null = null;

  /** Hangs up when nobody can be reached, so a dead call does not hold the microphone. */
  function watchConnection() {
    const isAlone = peers.size > 0 && ![...peers.values()].some((peer) => peer.isConnected());
    if (!isAlone) {
      cancelLost?.();
      cancelLost = null;
    } else {
      cancelLost ??= after(LOST_MS, () => end('lost'));
    }
  }

  // -------------------------------------------------------------------------
  // This person's sound and picture
  // -------------------------------------------------------------------------

  const isAudioOn = () => microphone?.enabled === true;
  /** Opening a device takes a moment; a second tap waits for the first. */
  let media: Promise<void> = Promise.resolve();

  function change(task: () => Promise<void>): Promise<void> {
    const run = media.then(() => (isOver ? undefined : task()));
    media = run.catch(() => {});
    return run;
  }

  const announce = () => {
    peers.forEach((peer) => peer.tell());
    changed();
  };

  /** Rejects when the microphone is refused. */
  const setAudio = (on: boolean) =>
    change(async () => {
      if (microphone) microphone.enabled = on;
      else if (on) {
        const track = await deps.openMicrophone();
        if (isOver) return deps.closeTrack(track);
        microphone = track;
        peers.forEach((peer) => peer.attach('audio', track));
      }
      announce();
    });

  function setCamera(track: CallTrack | null) {
    const old = camera;
    camera = track;
    if (track !== old) {
      peers.forEach((peer) => peer.attach('video', track));
      if (old) deps.closeTrack(old);
    }
    announce();
  }

  /** Rejects when the camera is refused. */
  const setVideo = (on: boolean, choice?: CameraChoice) =>
    change(async () => {
      if (on === (camera !== null)) return;
      const track = on ? await deps.openCamera(choice, null) : null;
      if (isOver) {
        if (track) deps.closeTrack(track);
        return;
      }
      setCamera(track);
    });

  const switchCamera = (choice: CameraChoice) =>
    change(async () => {
      if (!camera) return;
      const track = await deps.openCamera(choice, camera).catch(() => null);
      if (isOver) {
        if (track && track !== camera) deps.closeTrack(track);
        return;
      }
      setCamera(track);
    });

  /** Another microphone. The old one stays when the new one cannot be opened. */
  const switchMicrophone = () =>
    change(async () => {
      const track = await deps.openMicrophone();
      if (isOver) return deps.closeTrack(track);
      const old = microphone;
      track.enabled = old?.enabled ?? true;
      microphone = track;
      peers.forEach((peer) => peer.attach('audio', track));
      if (old) deps.closeTrack(old);
      announce();
    });

  // -------------------------------------------------------------------------
  // The end
  // -------------------------------------------------------------------------

  function end(reason: CallEnd) {
    if (isOver) return;
    isOver = true;
    timers.forEach((cancel) => cancel());
    timers.clear();
    peers.forEach((peer) => peer.close());
    peers.clear();
    strangers.clear();
    unsent = [];
    if (microphone) deps.closeTrack(microphone);
    if (camera) deps.closeTrack(camera);
    microphone = camera = null;
    deps.onEnd(reason);
  }

  const measureAll = () => {
    peers.forEach((peer) => peer.measure());
    after(STATS_MS, measureAll);
  };
  after(STATS_MS, measureAll);
  after(HEARTBEAT_MS, () => void beat());
  update(deps.call);

  return {
    callId,
    /** What the server last said about the call. */
    update,
    receive,
    /** The live socket went down or came back. */
    setOnline(on: boolean) {
      if (isOver) return;
      isOnline = on;
      if (!on) return;
      flush();
      // The network may be a different one now, and people may have come and gone meanwhile.
      peers.forEach((peer) => peer.restart());
      refreshedAt = -Infinity;
      refresh();
    },
    setAudio,
    setVideo,
    switchCamera,
    switchMicrophone,
    /** A hot phone or battery saver sends a smaller picture. */
    setStrained(on: boolean) {
      if (on === isStrained) return;
      isStrained = on;
      peers.forEach((peer) => peer.tune());
    },
    isAnswered: () => isAnswered,
    view: (): CallMedia => ({
      audio: isAudioOn(),
      video: camera !== null,
      camera,
      isAudioOnly: camera !== null && peers.size > 0 && [...peers.values()].every((peer) => peer.isAudioOnly()),
      peers: [...peers.values()].map((peer) => peer.view()),
    }),
    end,
  };
}

export type CallSession = ReturnType<typeof createCallSession>;
