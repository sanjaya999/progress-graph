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

/** Whether a person's security key is the one this device first saw, another one, or not known yet. */
export type PeerTrust = 'known' | 'changed' | 'unknown';

export interface CallPeer {
  userId: string;
  deviceId: string;
  /** Nothing connects to them, and nothing they send counts, unless this is `known`. */
  trust: PeerTrust;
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
  /** Paused for a phone call: nobody hears or sees this person, and they hear nobody. */
  isHeld: boolean;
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

/** What a picture starts at between two people. Left alone it starts near 300 kbps, and blurry, and climbs for many seconds. */
const VIDEO_START_KBPS = 1_000;

/** Asks the other side to begin with a sharp picture. It still drops at once when the network has no room. */
export function tuneVideo(sdp: string): string {
  const setting = `x-google-start-bitrate=${VIDEO_START_KBPS}`;
  let tuned = sdp;
  for (const [map, payload] of sdp.matchAll(/^a=rtpmap:(\d+) (?:VP8|VP9|H264|AV1)\/90000[^\r\n]*/gim)) {
    const line = new RegExp(`^a=fmtp:${payload} [^\\r\\n]*`, 'm').exec(tuned)?.[0];
    if (line?.includes(setting)) continue;
    tuned = line ? tuned.replace(line, () => `${line};${setting}`) : tuned.replace(map, () => `${map}\r\na=fmtp:${payload} ${setting}`);
  }
  return tuned;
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
/** In a group, with nobody else there. */
const EMPTY_MS = 60_000;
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
/** What one person may cost this device: each new connection and each address to try takes work. */
const REOPEN_GAP_MS = 2_000;
const MAX_CANDIDATES = 200;
const CANDIDATE_WINDOW_MS = 60_000;
const MAX_SENDERS = 200;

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
  /** Tells the server this device is still in the call. It never joins again. Rejects when the server is out of reach. */
  stillHere(): Promise<'here' | 'moved' | 'ended'>;
  /** Reads who is in the call again. The answer comes through `update`. */
  reread(): void;
  trust(userId: string): PeerTrust;
  /** The newest signal of each sender and kind in this call. It outlives a hang-up, so an old one cannot be repeated after joining again. */
  newest: Map<string, number>;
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
  let isAudioWanted = true;
  let isHeld = false;
  let hasSeenPeer = false;

  const peers = new Map<string, Peer>();
  /** In the call, but not connected: their key is not one this person has accepted. */
  const outsiders = new Map<string, { who: CallParticipant; trust: PeerTrust }>();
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
  let stamp = 0;

  function transmit(peer: Peer, signal: CallSignal) {
    if (isOver || peer.isClosed()) return;
    if (!isOnline || unsent.length) {
      hold(peer, signal);
      return;
    }
    // From the clock, so it also rises when the app starts over during a call.
    stamp = Math.max(stamp + 1, deps.now());
    deps.send(peer.who, { ...signal, n: stamp, toDeviceId: peer.who.deviceId }).catch(() => hold(peer, signal));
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
    /** Plays their sound, or keeps it quiet. */
    listen(): void;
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
    let received: CallTrack[] = [];
    let remote = { audio: true, video: false };
    let reopenedAt = -Infinity;
    let candidatesSince = -Infinity;
    let candidateCount = 0;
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
        received.push(track);
        listen();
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
      received = [];
      link = 'connecting';
      reopenedAt = deps.now();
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
      const tuned = tuneOpus(sdp);
      // With more people each picture is small, and all of them would start at once.
      transmit(peer, { type: 'description', description: { type, sdp: peers.size > 1 ? tuned : tuneVideo(tuned) } });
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
      // An app that starts over does so once. They repeat an offer that gets no answer.
      const isTooSoon = isNew && deps.now() - reopenedAt < REOPEN_GAP_MS;
      if (type === 'answer') {
        // A second answer to one offer, or one that comes too late.
        if (!hasOffered || isTooSoon) return;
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
        if (isIgnoring || isTooSoon) return;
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

    function isTooMany() {
      if (deps.now() - candidatesSince > CANDIDATE_WINDOW_MS) {
        candidatesSince = deps.now();
        candidateCount = 0;
      }
      return ++candidateCount > MAX_CANDIDATES;
    }

    function receive(signal: CallSignal) {
      if (signal.type === 'media') {
        remote = { audio: signal.audio, video: signal.video };
        changed();
      } else if (signal.type === 'description') {
        const { type, sdp } = signal.description;
        if (type === 'offer' || type === 'answer') run(() => accept(type, sdp));
      } else if (signal.candidate && !isTooMany()) {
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
        reread();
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

    const tell = () => transmit(peer, { type: 'media', audio: microphone?.enabled === true, video: camera !== null && !isHeld && !isAudioOnly });

    const listen = () =>
      received.forEach((track) => {
        track.enabled = !isHeld;
      });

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
        trust: 'known',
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
      listen,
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
      const age = deps.now() - joinedAt;
      if (age > MOVED_MS) end('elsewhere');
      // Old news, or two devices answered at once and this one lost. The server knows which.
      else cancelMoved ??= after(MOVED_MS - age, () => void check());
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
    for (const key of outsiders.keys()) if (!current.has(key)) hasChanged = outsiders.delete(key);
    for (const [key, who] of current) {
      if (peers.has(key) || outsiders.has(key)) continue;
      const trust = deps.trust(who.userId);
      if (trust === 'known') admit(key, who);
      else outsiders.set(key, { who, trust });
      hasSeenPeer = hasChanged = true;
    }
    if (hasChanged) peers.forEach((peer) => peer.tune());
    watchConnection();
    if (hasSeenPeer && peers.size + outsiders.size === 0) return end('ended');
    changed();
  }

  let cancelMoved: (() => void) | null = null;

  function admit(key: string, who: CallParticipant) {
    const peer = createPeer(who);
    peers.set(key, peer);
    strangers.get(key)?.signals.forEach(peer.receive);
    strangers.delete(key);
  }

  /** A key may change, be accepted, or only become known, during a call. */
  function checkTrust() {
    let hasChanged = false;
    for (const [key, peer] of peers) {
      if (deps.trust(peer.who.userId) !== 'changed') continue;
      peers.delete(key);
      peer.close();
      outsiders.set(key, { who: peer.who, trust: 'changed' });
      hasChanged = true;
    }
    for (const [key, { who, trust: was }] of outsiders) {
      const trust = deps.trust(who.userId);
      if (trust === was) continue;
      if (trust === 'known') {
        outsiders.delete(key);
        admit(key, who);
      } else {
        outsiders.set(key, { who, trust });
      }
      hasChanged = true;
    }
    if (!hasChanged) return;
    peers.forEach((peer) => peer.tune());
    watchConnection();
    changed();
  }

  /** Answers whether the server was reached. Out of reach changes nothing. */
  async function check(): Promise<boolean> {
    const place = await deps.stillHere().catch(() => null);
    if (place === 'moved') end('elsewhere');
    else if (place === 'ended') end('ended');
    return place !== null;
  }

  let rereadAt = -Infinity;

  /** Reads the list of people again, at most every few seconds. */
  function reread() {
    if (isOver || !isOnline || deps.now() - rereadAt < REFRESH_GAP_MS) return;
    rereadAt = deps.now();
    deps.reread();
  }

  /** Runs without the live socket too: that one closes and returns during a long call. */
  const beat = async () => {
    const isHeard = await check();
    if (!isOver) after(isHeard ? HEARTBEAT_MS : HEARTBEAT_RETRY_MS, () => void beat());
  };

  /** Each kind only moves forward, so a repeated or late signal cannot undo a newer one. */
  function isNews(from: CallParticipant, { type, n, toDeviceId }: CallSignal): boolean {
    const place = `${keyOf(from)}:${type}`;
    const last = deps.newest.get(place);
    if (toDeviceId !== deviceId || n === undefined || (last !== undefined && n <= last)) return false;
    if (last === undefined && deps.newest.size >= MAX_SENDERS) return false;
    deps.newest.set(place, n);
    return true;
  }

  function receive(from: CallParticipant & { callId: string }, signal: CallSignal) {
    if (isOver || from.callId !== callId || from.userId === userId) return;
    const trust = deps.trust(from.userId);
    if (trust === 'changed' || !isNews(from, signal)) return;
    const key = keyOf(from);
    const peer = peers.get(key);
    if (peer) return trust === 'known' ? peer.receive(signal) : undefined;

    // Not in the call as far as this device knows, or not known yet. Nothing they send reaches a
    // connection unless the server confirms them and their key is the one this device knows.
    for (const [other, held] of strangers) if (deps.now() - held.at > STRANGER_KEEP_MS) strangers.delete(other);
    let held = strangers.get(key);
    if (!held) {
      if (strangers.size >= SOCIAL_LIMITS.callMembers) return;
      held = { signals: [], at: deps.now() };
      strangers.set(key, held);
      after(STRANGER_MS, () => {
        if (strangers.has(key)) reread();
      });
    }
    if (held.signals.length < MAX_HELD) held.signals.push(signal);
  }

  let alone: 'lost' | 'ended' | null = null;
  let cancelAlone: (() => void) | null = null;

  /** Hangs up when nobody can be reached or nobody is there, so a dead call does not hold the microphone. */
  function watchConnection() {
    const isConnected = [...peers.values()].some((peer) => peer.isConnected());
    // While it still rings, the ring has a limit of its own.
    const next = isConnected ? null : peers.size ? 'lost' : isAnswered ? 'ended' : null;
    if (next === alone) return;
    alone = next;
    cancelAlone?.();
    cancelAlone = next && after(next === 'lost' ? LOST_MS : EMPTY_MS, () => end(next));
  }

  // -------------------------------------------------------------------------
  // This person's sound and picture
  // -------------------------------------------------------------------------

  function applyDevices() {
    if (microphone) microphone.enabled = isAudioWanted && !isHeld;
    if (camera) camera.enabled = !isHeld;
  }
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
      if (on && !microphone) {
        const track = await deps.openMicrophone();
        if (isOver) return deps.closeTrack(track);
        microphone = track;
        peers.forEach((peer) => peer.attach('audio', track));
      }
      isAudioWanted = on;
      applyDevices();
      announce();
    });

  function setCamera(track: CallTrack | null) {
    const old = camera;
    camera = track;
    applyDevices();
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
      microphone = track;
      applyDevices();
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
    outsiders.clear();
    strangers.clear();
    unsent = [];
    if (microphone) deps.closeTrack(microphone);
    if (camera) deps.closeTrack(camera);
    microphone = camera = null;
    deps.onEnd(reason);
  }

  const measureAll = () => {
    checkTrust();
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
      rereadAt = -Infinity;
      reread();
      void check();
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
    /** A phone call began or ended on this phone. */
    setHeld(on: boolean) {
      if (isOver || on === isHeld) return;
      isHeld = on;
      applyDevices();
      peers.forEach((peer) => peer.listen());
      announce();
    },
    isAnswered: () => isAnswered,
    view: (): CallMedia => ({
      audio: microphone !== null && isAudioWanted,
      video: camera !== null,
      camera,
      isAudioOnly: camera !== null && peers.size > 0 && [...peers.values()].every((peer) => peer.isAudioOnly()),
      isHeld,
      peers: [
        ...[...peers.values()].map((peer) => peer.view()),
        ...[...outsiders.values()].map(
          ({ who, trust }): CallPeer => ({
            ...who,
            trust,
            stream: null,
            videoTrackId: null,
            audio: true,
            video: false,
            speaking: false,
            link: 'connecting',
            isWeak: false,
          }),
        ),
      ],
    }),
    end,
  };
}

export type CallSession = ReturnType<typeof createCallSession>;
